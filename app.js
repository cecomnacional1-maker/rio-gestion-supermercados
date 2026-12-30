const SUPABASE_URL = "https://pmvxgherwdyzbhvzyfio.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_UW0FhVC5VBE_z8ty7jDWuA_Vg2pUHI8";
const IDLE_TIMEOUT_MS = 60_000;
const IDLE_WARNING_LEAD_MS = 10_000;

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
window.sb = sb;

const state = {
  user: null,
  profile: null,
  pendingMfaSession: null,
  pendingTotpFactorId: null,
  pendingMfaChallengeId: null,
  consumptionSubmode: "main",
  regions: [],
  stores: [],
  visibleStores: [],
  profiles: [],
  userPresence: new Map(),
  presenceWriteError: "",
  presenceHeartbeatTimer: null,
  presenceVisibilityListenerBound: false,
  idleWarningTimer: null,
  idleLogoutTimer: null,
  idleActivityListenerBound: false,
  fuelLogs: [],
  arqueos: [],
  valijas: [],
  shifts: [],
  schedulePositions: [],
  scheduleShifts: [],
  scheduleStaff: [],
  scheduleAssignments: [],
  scheduleAttendance: [],
  scheduleAttendanceChannel: null,
  adHocDurationTimer: null,
  bcvRate: Number(localStorage.getItem("rio_bcv_rate") || 0),
  audioCtx: null,
  alarmInterval: null,
  alarmChannel: null,
  operationEventChannel: null,
  operationNotificationChannel: null,
  operationNotifications: [],
  userNotifications: [],
  notificationChannel: null,
  notificationReminderTimer: null,
  localNotifications: [],
  photoGalleries: new Map(),
  photoGallerySequence: 0,
  photoGalleryItems: [],
  photoGalleryIndex: 0,
  installPrompt: null,
  visitWorkflowChannel: null,
  visitDurationTimer: null,
  afluenciaGroup: "day",
  afluenciaCsvRows: [],
  historyRows: [],
  historyDownloadUrl: "",
  rondaRows: [],
  operationEventRows: [],
  receptionRows: [],
  receptionPhotoUrls: new Map(),
};

const ROLE_LABELS = {
  super_admin: "Dueño del sistema",
  admin: "Administrador Nacional",
  cecom: "CECOM Nacional",
  coordinator: "Coordinador Regional",
  supervisor: "Supervisor de Tienda",
  operator: "Operador",
  inspector: "Inspector",
  cecom_operator: "Operador CENDI",
  gerente: "Gerente Nacional",
  gerente_nacional: "Gerente Nacional",
  manager: "Gerente Nacional",
  national_manager: "Gerente Nacional",
};

function normalizeRole(value) {
  const role = String(value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (["admin", "administrador", "administrator", "administrador_nacional"].includes(role)) return "admin";
  if (["gerente", "gerente_nacional", "manager", "national_manager"].includes(role)) return "gerente";
  if (["coordinador", "coordinador_regional"].includes(role)) return "coordinator";
  if (["supervisor_de_tienda"].includes(role)) return "supervisor";
  if (["operador"].includes(role)) return "operator";
  if (["cecom_nacional"].includes(role)) return "cecom";
  return role;
}

function isAdminRole(value = state.profile?.role) {
  return ["admin", "super_admin"].includes(normalizeRole(value));
}

function hasAnyRole(roles, value = state.profile?.role) {
  const role = normalizeRole(value);
  return roles.includes(role) || (role === "super_admin" && roles.includes("admin"));
}

const DEFAULT_POSITIONS = ["Supervisor PCP", "Operador CECOM", "Inspector PCP"];
const DEFAULT_SHIFT_NAMES = ["Apertura", "Cierre", "Intermedio"];

const FORMAT_META = {
  "CLI-CNT": {
    eyebrow: "AFUENCIA · CORTES MILITARES",
    title: "Conteo de clientes",
    subtitle: "Registra de forma independiente los cuatro tramos del día, en el horario configurado.",
    summaryTitle: "Conteo por tienda",
  },
  "HUR-REG": {
    eyebrow: "PREVENCIÓN · PÉRDIDAS",
    title: "Control de hurtos",
    subtitle: "Casos detectados, artículos y montos recuperados por tienda.",
    summaryTitle: "Últimos hurtos por tienda",
  },
  "CON-REG": {
    eyebrow: "OPERACIÓN INTERNA",
    title: "Consumos",
    subtitle: "Control de consumos internos y externos.",
    summaryTitle: "Últimos consumos por tienda",
  },
};

const $ = (id) => document.getElementById(id);

function getActorName() {
  return (
    state.profile?.full_name ||
    state.profile?.username ||
    state.user?.email ||
    "Usuario"
  );
}
async function getValidAccessToken() {
  const { data: sessData } = await sb.auth.getSession();
  const session = sessData?.session;
  if (!session?.access_token) {
    const { data: refreshed, error } = await sb.auth.refreshSession();
    if (error || !refreshed?.session?.access_token) return null;
    return refreshed.session.access_token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (session.expires_at && session.expires_at - nowSec < 60) {
    const { data: refreshed, error } = await sb.auth.refreshSession();
    if (!error && refreshed?.session?.access_token) {
      return refreshed.session.access_token;
    }
  }
  return session.access_token;
}

async function callManageUsers(payload) {
  const accessToken = await getValidAccessToken();
  if (!accessToken) {
    throw new Error("Sesión expirada. Haz Salir y vuelve a iniciar sesión.");
  }

  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/manage-users`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    console.error("No se pudo conectar con manage-users:", error);
    throw new Error(
      "No se pudo conectar con la función de usuarios. Verifica que manage-users esté desplegada y que ALLOWED_ORIGINS incluya el dominio de esta app."
    );
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) {
    throw new Error(data?.error || data?.message || `Error HTTP ${res.status}`);
  }
  return data;
}

function updateLiveClock() {
  const el = $("liveClock");
  if (!el) return;
  const now = new Date();
  const fecha = now.toLocaleDateString("es-VE", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const hora = now.toLocaleTimeString("es-VE", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  el.textContent = `${fecha} · ${hora}`;
}

function updateCfUsdPreview() {
  const bs = Number($("cfBs")?.value || 0);
  const rate = Number($("cfRate")?.value || state.bcvRate || 0);
  const usd = rate > 0 ? bs / rate : 0;
  const el = $("cfUsdPreview");
  if (el) {
    el.textContent =
      rate > 0
        ? `Equivalente calculado: $${usd.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD (tasa ${rate.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 4 })})`
        : "Equivalente calculado: ingresa la tasa BCV";
  }
}

async function fetchBcvRate() {
  const pill = $("liveBcv");
  const rateInput = $("cfRate");
  try {
    const res = await fetch("https://ve.dolarapi.com/v1/dolares/oficial");
    const data = await res.json();
    const rate = Number(data?.promedio || data?.venta || 0);
    if (rate > 0) {
      state.bcvRate = rate;
      localStorage.setItem("rio_bcv_rate", String(rate));
    }
  } catch (err) {
    console.warn("No se pudo actualizar tasa BCV en vivo:", err);
  }

  if (pill) {
    pill.textContent =
      state.bcvRate > 0
        ? `BCV: ${state.bcvRate.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bs/$`
        : "BCV: N/D";
  }
  if (rateInput && (!rateInput.value || Number(rateInput.value) <= 0) && state.bcvRate > 0) {
    rateInput.value = state.bcvRate.toFixed(4);
    updateCfUsdPreview();
  }
  updateArqueoUsdPreviews();
}

function showToast(msg) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 3200);
}

function initializePwa() {
  const installButton = $("installAppBtn");
  const isStandalone = window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  if (installButton) installButton.hidden = isStandalone;
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register("./sw.js").catch((error) => {
      console.error("No se pudo registrar el Service Worker:", error);
    });
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    if (isStandalone) return;
    state.installPrompt = event;
    if (installButton) installButton.hidden = false;
  });
  window.addEventListener("appinstalled", () => {
    state.installPrompt = null;
    if (installButton) installButton.hidden = true;
    showToast("Río Gestión se instaló correctamente.");
  });
  installButton?.addEventListener("click", async () => {
    if (state.installPrompt) {
      state.installPrompt.prompt();
      const { outcome } = await state.installPrompt.userChoice;
      if (outcome === "accepted") showToast("Instalación iniciada.");
      state.installPrompt = null;
      installButton.hidden = true;
      return;
    }
    if (/iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream) {
      $("iosInstallDialog")?.showModal();
      return;
    }
    showToast("Para instalar, abre el menú del navegador y selecciona Instalar aplicación o Agregar a pantalla de inicio.");
  });
  if (!isStandalone && /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream &&
      !window.navigator.standalone && installButton) {
    installButton.hidden = false;
  }
}

function registerPhotoGallery(items, metadata = {}) {
  const usableItems = (items || []).filter((item) => item?.url);
  if (!usableItems.length) return "";
  const key = `gallery-${++state.photoGallerySequence}`;
  state.photoGalleries.set(key, {
    items: usableItems,
    metadata,
  });
  return `<button type="button" class="button button-soft photo-gallery-button" data-open-photo-gallery="${key}">Ver fotos (${usableItems.length})</button>`;
}

function openPhotoGallery(key, startIndex = 0) {
  const gallery = state.photoGalleries.get(key);
  const modal = $("photoGalleryModal");
  if (!gallery || !modal) return;
  state.photoGalleryItems = gallery.items;
  state.photoGalleryMeta = gallery.metadata;
  state.photoGalleryIndex = Math.max(0, Math.min(startIndex, gallery.items.length - 1));
  renderPhotoGalleryImage();
  modal.showModal();
}

function renderPhotoGalleryImage() {
  const item = state.photoGalleryItems[state.photoGalleryIndex];
  if (!item) return;
  const image = $("photoGalleryImage");
  const spinner = $("photoGallerySpinner");
  const error = $("photoGalleryError");
  image.hidden = true;
  error.hidden = true;
  spinner.hidden = false;
  image.onload = () => {
    spinner.hidden = true;
    image.hidden = false;
  };
  image.onerror = () => {
    spinner.hidden = true;
    error.hidden = false;
  };
  image.src = item.url;
  image.alt = item.alt || "Evidencia fotográfica";
  $("photoGalleryTitle").textContent = item.title || "Evidencia fotográfica";
  const meta = state.photoGalleryMeta || {};
  $("photoGalleryMeta").textContent = [
    meta.store,
    meta.date,
    meta.reference,
  ].filter(Boolean).join(" · ") || item.filename || "";
  $("photoGalleryCounter").textContent = `${state.photoGalleryIndex + 1} de ${state.photoGalleryItems.length}`;
  $("photoGalleryPrevious").disabled = state.photoGalleryItems.length < 2;
  $("photoGalleryNext").disabled = state.photoGalleryItems.length < 2;
  const filename = item.filename || `evidencia_${safeFilename(meta.reference || "registro")}_${safeFilename(meta.date || todayISO())}.jpg`;
  $("photoGalleryDownload").setAttribute("download", filename);
  $("photoGalleryDownload").href = item.url;
}

function safeFilename(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60) || "registro";
}

function bindPhotoGallery() {
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-open-photo-gallery]");
    if (button) openPhotoGallery(button.dataset.openPhotoGallery);
  });
  $("photoGalleryClose")?.addEventListener("click", () => $("photoGalleryModal").close());
  $("photoGalleryPrevious")?.addEventListener("click", () => {
    state.photoGalleryIndex = (state.photoGalleryIndex - 1 + state.photoGalleryItems.length) % state.photoGalleryItems.length;
    renderPhotoGalleryImage();
  });
  $("photoGalleryNext")?.addEventListener("click", () => {
    state.photoGalleryIndex = (state.photoGalleryIndex + 1) % state.photoGalleryItems.length;
    renderPhotoGalleryImage();
  });
  $("photoGalleryDownload")?.addEventListener("click", async (event) => {
    const item = state.photoGalleryItems[state.photoGalleryIndex];
    if (!item?.url) return;
    event.preventDefault();
    try {
      const response = await fetch(item.url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blobUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = $("photoGalleryDownload").download;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    } catch (error) {
      console.warn("Descarga directa de evidencia falló; se abre la foto en otra pestaña.", error);
      window.open(item.url, "_blank", "noopener,noreferrer");
      showToast("No se pudo descargar automáticamente. Se abrió la foto para guardarla manualmente.");
    }
  });
  document.addEventListener("keydown", (event) => {
    if (!$("photoGalleryModal")?.open) return;
    if (event.key === "ArrowRight") $("photoGalleryNext")?.click();
    if (event.key === "ArrowLeft") $("photoGalleryPrevious")?.click();
  });
}

function playNotificationAlarm() {
  if (localStorage.getItem("rio_notification_sound") !== "true") return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    state.audioCtx ||= new AudioContextClass();
    const oscillator = state.audioCtx.createOscillator();
    const gain = state.audioCtx.createGain();
    oscillator.frequency.value = 740;
    gain.gain.value = 0.045;
    oscillator.connect(gain);
    gain.connect(state.audioCtx.destination);
    oscillator.start();
    oscillator.stop(state.audioCtx.currentTime + 0.22);
  } catch (error) {
    console.warn("No se pudo reproducir la alarma de notificación:", error);
  }
}

async function showSystemNotification(title, body) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification(title, {
        body,
        tag: "rio-gestion-notification",
        icon: "./pwa/icon-192.svg",
        data: { url: "./" },
      });
      return;
    }
    new Notification(title, { body, tag: "rio-gestion-notification" });
  } catch (error) {
    console.warn("No se pudo mostrar la notificación del sistema:", error);
  }
}

function renderNotificationCenter() {
  const list = $("notificationCenterList");
  if (!list) return;
  const entries = [...state.localNotifications, ...state.userNotifications];
  const unread = state.userNotifications.filter((item) => !item.read_at).length;
  const badge = $("notificationUnreadBadge");
  if (badge) {
    badge.hidden = unread === 0;
    badge.textContent = String(unread);
  }
  $("notificationCenterMeta").textContent = `${entries.length} aviso(s); ${unread} sin leer.`;
  if (!entries.length) {
    list.innerHTML = '<p class="history-notice">No hay avisos recientes.</p>';
    return;
  }
  list.replaceChildren();
  entries.forEach((item) => {
    const article = document.createElement("article");
    article.className = `notification-center-item${item.read_at ? "" : " is-unread"}`;
    const title = document.createElement("strong");
    title.textContent = item.title || "Aviso";
    const message = document.createElement("p");
    message.textContent = item.message || "";
    const date = document.createElement("small");
    date.textContent = new Date(item.created_at || Date.now()).toLocaleString("es-VE");
    article.append(title, message, date);
    list.append(article);
  });
}

async function loadNotificationCenter() {
  if (!state.profile?.id) return;
  const { data, error } = await sb.from("user_notifications")
    .select("id,type,title,message,metadata,created_at,read_at")
    .eq("user_id", state.profile.id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    const missingTable = /relation .* does not exist|PGRST205|404/i.test(`${error.message || ""} ${error.code || ""}`);
    $("notificationCenterMeta").textContent = missingTable
      ? "Pendiente: ejecuta pilot-notifications-and-workflow.sql en Supabase."
      : `No se pudieron cargar los avisos: ${error.message}`;
    return;
  }
  state.userNotifications = data || [];
  renderNotificationCenter();
}

function subscribeUserNotifications() {
  if (!state.profile?.id || state.notificationChannel) return;
  state.notificationChannel = sb.channel(`user-notifications-${state.profile.id}`)
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "user_notifications",
      filter: `user_id=eq.${state.profile.id}`,
    }, (payload) => {
      const notice = payload.new;
      state.userNotifications.unshift(notice);
      state.userNotifications = state.userNotifications.slice(0, 100);
      renderNotificationCenter();
      playNotificationAlarm();
      showSystemNotification(notice.title, notice.message);
    })
    .subscribe();
}

async function checkCountReminders() {
  if (!["operator", "supervisor"].includes(state.profile?.role) || !state.profile.store_id) return;
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const settings = Array.from(document.querySelectorAll("[data-count-reminder]"));
  const due = settings.filter((input) => input.value === time);
  if (!due.length) return;
  const today = todayISO();
  for (const input of due) {
    const index = Number(input.dataset.countReminder);
    const sentKey = `rio_count_reminder_${state.profile.id}_${today}_${index}`;
    if (localStorage.getItem(sentKey)) continue;
    const { data: template, error: templateError } = await sb.from("form_templates")
      .select("id").eq("code", "CLI-CNT").maybeSingle();
    if (templateError || !template?.id) {
      console.warn("No se pudo comprobar el recordatorio de conteo:", templateError);
      continue;
    }
    const { data: reports, error } = await sb.from("form_submissions")
      .select("answers_json")
      .eq("template_id", template.id)
      .eq("store_id", state.profile.store_id)
      .gte("submitted_at", new Date(`${today}T00:00:00`).toISOString())
      .lte("submitted_at", new Date(`${today}T23:59:59.999`).toISOString())
      .order("submitted_at", { ascending: false })
      .limit(1);
    if (error) {
      console.warn("No se pudo revisar el tramo de conteo:", error);
      continue;
    }
    const values = reports?.[0]?.answers_json?.count_block_values || {};
    if (values[index] !== undefined && values[index] !== null && values[index] !== "") continue;
    const message = `Es hora de cargar el tramo ${index + 1} del Conteo de Clientes.`;
    const item = { title: "Recordatorio de conteo", message, created_at: new Date().toISOString(), read_at: null };
    state.localNotifications.unshift(item);
    state.localNotifications = state.localNotifications.slice(0, 20);
    localStorage.setItem(sentKey, "1");
    renderNotificationCenter();
    playNotificationAlarm();
    showSystemNotification(item.title, item.message);
  }
}

function initNotificationPreferences() {
  const reminderSettings = $("countReminderSettings");
  if (reminderSettings) reminderSettings.hidden = !["operator", "supervisor"].includes(state.profile?.role);
  const sound = $("notificationSoundEnabled");
  if (sound) {
    sound.checked = localStorage.getItem("rio_notification_sound") === "true";
    sound.addEventListener("change", () => localStorage.setItem("rio_notification_sound", String(sound.checked)));
  }
  document.querySelectorAll("[data-count-reminder]").forEach((input) => {
    input.value = localStorage.getItem(`rio_count_reminder_${input.dataset.countReminder}`) || "";
    input.addEventListener("change", () => localStorage.setItem(`rio_count_reminder_${input.dataset.countReminder}`, input.value));
  });
  $("notificationPermissionBtn")?.addEventListener("click", async () => {
    if (!("Notification" in window)) return showToast("Este navegador no permite notificaciones del sistema.");
    try {
      const permission = await Notification.requestPermission();
      showToast(permission === "granted" ? "Avisos del sistema activados." : "El permiso de notificaciones no fue concedido.");
    } catch (error) {
      showToast(`No se pudo solicitar el permiso: ${error.message}`);
    }
  });
  $("notificationMarkAllRead")?.addEventListener("click", async () => {
    const ids = state.userNotifications.filter((item) => !item.read_at).map((item) => item.id);
    if (!ids.length) return;
    const { error } = await sb.from("user_notifications")
      .update({ read_at: new Date().toISOString() })
      .in("id", ids);
    if (error) return showToast(`No se pudieron marcar los avisos: ${error.message}`);
    await loadNotificationCenter();
  });
  if (state.notificationReminderTimer) window.clearInterval(state.notificationReminderTimer);
  state.notificationReminderTimer = window.setInterval(checkCountReminders, 30_000);
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function formatNum(n) {
  return new Intl.NumberFormat("es-VE").format(Number(n || 0));
}

function getClientCountCuts(answers = {}) {
  if (answers.count_block_values && typeof answers.count_block_values === "object") {
    const cuts = [0, 1, 2, 3].map((index) => Number(answers.count_block_values[index] || 0));
    cuts.push(0);
    return {
      c12: cuts[0], c15: cuts[1], c18: cuts[2], c22: cuts[3], c00: 0,
      total: cuts.reduce((sum, value) => sum + value, 0),
    };
  }
  if (Number.isInteger(Number(answers.count_block_index)) &&
      Number(answers.count_block_index) >= 0 && Number(answers.count_block_index) < 4) {
    const cuts = [0, 0, 0, 0, 0];
    cuts[Number(answers.count_block_index)] = Number(answers.count_block_value) || 0;
    return {
      c12: cuts[0], c15: cuts[1], c18: cuts[2], c22: cuts[3], c00: 0,
      total: cuts.reduce((sum, value) => sum + value, 0),
    };
  }
  const values = Object.entries(answers)
    .filter(([key, value]) => {
      const normalizedKey = key.toLowerCase();
      return (
        (typeof value === "number" ||
          (value !== "" && !Number.isNaN(Number(value)))) &&
        !normalizedKey.includes("obs") &&
        !normalizedKey.includes("operador")
      );
    })
    .map(([, value]) => Number(value || 0));

  const cuts = values.slice(0, 4);
  cuts.push(0);
  return {
    c12: cuts[0],
    c15: cuts[1],
    c18: cuts[2],
    c22: cuts[3],
    c00: cuts[4],
    total: cuts.reduce((sum, value) => sum + value, 0),
  };
}

function renderTrendChart(svgId, labelsId, yAxisId, points, height = 205) {
  const svg = $(svgId);
  const labels = $(labelsId);
  const yAxis = yAxisId ? $(yAxisId) : null;
  if (!svg || !labels) return;

  const values = points.map((point) => Math.max(0, Number(point.value) || 0));
  const maxValue = Math.max(...values, 1);
  const chartWidth = 640;
  const chartHeight = height;
  const top = 12;
  const bottom = chartHeight - 18;
  const coordinates = values.map((value, index) => ({
    x: values.length > 1 ? (index / (values.length - 1)) * chartWidth : chartWidth / 2,
    y: bottom - (value / maxValue) * (bottom - top),
  }));

  if (!points.length) {
    svg.innerHTML = `<text x="320" y="${Math.round(chartHeight / 2)}" text-anchor="middle" fill="#8999a0" font-size="12">Sin datos para los filtros seleccionados</text>`;
  } else {
    const path = coordinates.map((point) => `${point.x},${point.y}`).join(" ");
    svg.innerHTML =
      `<line x1="0" y1="${bottom}" x2="${chartWidth}" y2="${bottom}" stroke="#e6eeec" />` +
      `<polyline points="${path}" fill="none" stroke="var(--teal)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />` +
      coordinates
        .map((point) => `<circle cx="${point.x}" cy="${point.y}" r="4" fill="var(--teal)" />`)
        .join("");
  }

  const visibleLabelIndexes = new Set(
    points.length <= 7
      ? points.map((_, index) => index)
      : Array.from({ length: 7 }, (_, index) =>
          Math.round((index * (points.length - 1)) / 6)
        )
  );
  labels.replaceChildren(
    ...points
      .filter((_, index) => visibleLabelIndexes.has(index))
      .map((point) => {
        const label = document.createElement("span");
        label.textContent = point.label;
        return label;
      })
  );

  if (yAxis) {
    yAxis.replaceChildren(
      ...[maxValue, Math.round(maxValue / 2), 0].map((value) => {
        const label = document.createElement("span");
        label.textContent = formatNum(value);
        return label;
      })
    );
  }
}

async function loadClientCountRows(fromDate, toDate) {
  const { data: template, error: templateError } = await sb
    .from("form_templates")
    .select("id")
    .eq("code", "CLI-CNT")
    .maybeSingle();
  if (templateError) throw templateError;
  if (!template?.id) return [];

  // Venezuela does not observe DST. Use -04:00 explicitly so the date range
  // is stable regardless of the timezone configured in the browser.
  const from = fromDate ? new Date(`${fromDate}T00:00:00-04:00`).toISOString() : null;
  const through = toDate ? new Date(`${toDate}T23:59:59.999-04:00`).toISOString() : null;
  const pageSize = 1000;
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    let query = sb
      .from("form_submissions")
      .select("store_id, answers_json, submitted_at")
      .eq("template_id", template.id)
      .order("submitted_at", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (from) query = query.gte("submitted_at", from);
    if (through) query = query.lte("submitted_at", through);

    const { data, error } = await query;
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

function getGroupedClientCounts(rows, group) {
  const totals = new Map();
  for (const row of rows) {
    const date = new Date(row.submitted_at);
    if (Number.isNaN(date.getTime())) continue;
    let key;
    let label;
    if (group === "month") {
      key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      label = date.toLocaleDateString("es-VE", { month: "short", year: "2-digit" });
    } else if (group === "week") {
      const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
      key = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
      label = monday.toLocaleDateString("es-VE", { day: "2-digit", month: "2-digit" });
    } else {
      key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      label = date.toLocaleDateString("es-VE", { day: "2-digit", month: "2-digit" });
    }
    const entry = totals.get(key) || { label, value: 0 };
    entry.value += getClientCountCuts(row.answers_json || {}).total;
    totals.set(key, entry);
  }
  return Array.from(totals.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, value]) => value);
}

function playBeep() {
  try {
    if (!state.audioCtx) {
      state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (state.audioCtx.state === "suspended") {
      state.audioCtx.resume();
    }
    const osc = state.audioCtx.createOscillator();
    const gain = state.audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, state.audioCtx.currentTime);
    gain.gain.setValueAtTime(0.18, state.audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, state.audioCtx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(state.audioCtx.destination);
    osc.start();
    osc.stop(state.audioCtx.currentTime + 0.45);
  } catch (e) {
    console.warn("Audio bloqueado por navegador hasta interacción:", e);
  }
}

function startAlarmUI(title, message) {
  const titleEl = $("alarmTitle");
  const msgEl = $("alarmMessage");
  const banner = $("alarmBanner");
  if (titleEl) titleEl.textContent = title || "Recordatorio de control semanal (Lunes)";
  if (msgEl) msgEl.textContent = message || "Hay pendientes por reportar en las tiendas.";
  if (banner) banner.classList.add("show");
  if (!state.alarmInterval) {
    playBeep();
    state.alarmInterval = setInterval(playBeep, 5000);
  }
}

function stopAlarmUI() {
  if (state.alarmInterval) {
    clearInterval(state.alarmInterval);
    state.alarmInterval = null;
  }
  $("alarmBanner")?.classList.remove("show");
}

function setActiveNav(pageId, templateCode = "") {
  document.querySelectorAll(".nav-link").forEach((b) => b.classList.remove("active"));
  let btn = null;
  if (pageId === "registros" && templateCode) {
    btn = document.querySelector(`.nav-link[data-page="registros"][data-template="${templateCode}"]`);
  }
  if (!btn) {
    btn = document.querySelector(`.nav-link[data-page="${pageId}"]`);
  }
  if (btn) btn.classList.add("active");
}

function switchPage(pageId, templateCode = "") {
  const role = normalizeRole(state.profile?.role);
  const permissionsRole = role === "super_admin" ? "admin" : role;
  const pageRoles = {
    "panel-coordinador": ["admin", "coordinator"],
    planificacion: ["admin", "coordinator"],
    "visitas-cecom": ["admin", "cecom", "gerente", "manager", "national_manager", "gerente_nacional"],
    "visitas-imprevistas": ["admin", "cecom", "coordinator", "supervisor", "operator", "gerente", "manager", "national_manager", "gerente_nacional"],
    notificaciones: ["admin", "cecom", "coordinator", "supervisor", "operator", "gerente", "manager", "national_manager", "gerente_nacional"],
  };
  const allowedRoles = pageRoles[pageId];
  if ((permissionsRole === "inspector" && pageId !== "recepcion") ||
      (permissionsRole === "cecom_operator" && !["recepcion", "rondas"].includes(pageId)) ||
      (allowedRoles && !allowedRoles.includes(permissionsRole))) {
    pageId = permissionsRole === "inspector" || permissionsRole === "cecom_operator" ? "recepcion" : "dashboard";
    templateCode = "";
  }
  document.querySelectorAll(".page").forEach((p) => p.classList.remove("active"));
  const target = $(`page-${pageId}`);
  if (target) target.classList.add("active");
  setActiveNav(pageId, templateCode);

  if (pageId === "horarios") {
    loadScheduleModule();
  }
  if (pageId === "control-final") {
    if ($("cfRate") && (! $("cfRate").value || Number($("cfRate").value) <= 0) && state.bcvRate > 0) {
      $("cfRate").value = state.bcvRate.toFixed(4);
    }
    updateCfUsdPreview();
    loadControlFinalModule();
  }
  if (pageId === "valijas" && typeof window.refreshValijasModule === "function") {
    window.refreshValijasModule();
  }
  if (pageId === "arqueos" && typeof window.refreshArqueosModule === "function") {
    window.refreshArqueosModule();
  }
  if (pageId === "pernocta" && typeof window.refreshRondasModule === "function") {
    window.refreshRondasModule();
  }
  if (
    pageId === "aperturas-cierres" &&
    typeof window.refreshStoreOperationEvents === "function"
  ) {
    window.refreshStoreOperationEvents();
  }
  if (pageId === "dashboard" && typeof window.refreshDashboardIndicators === "function") {
    window.refreshDashboardIndicators();
  }
  if (pageId === "historial" && state.profile) {
    loadHistoryModule();
    if (isAdminRole()) loadOperationalArchives();
  }
  if (pageId === "recepcion") loadReceptionModule();
  if (pageId === "notificaciones") loadNotificationCenter();
  if (pageId === "dashboard" && role === "supervisor") {
    window.loadSupervisorVisitAlert?.();
  }
  if (pageId === "panel-coordinador") window.loadCoordinatorVisitPanel?.();
  if (pageId === "planificacion") window.loadVisitPlanning?.();
  if (pageId === "visitas-cecom") window.loadCecomVisitValidation?.();
  if (pageId === "visitas-imprevistas") window.loadAdHocVisits?.();
}

function setReceptionTab(tabName) {
  const allowedTabs = ["summary", "new", "gate", "history"];
  if (!allowedTabs.includes(tabName)) return;
  document.querySelectorAll("[data-reception-tab]").forEach((button) => {
    const active = button.dataset.receptionTab === tabName;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  document.querySelectorAll(".reception-panel").forEach((panel) => {
    const active = panel.id === `reception-${tabName}`;
    panel.classList.toggle("active", active);
    panel.hidden = !active;
  });
}

function escapeReceptionHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function esc(value) {
  return escapeReceptionHtml(value);
}

function receptionStageLabel(stage) {
  return { gate: "En portón", dock: "En muelle", exit: "Salida" }[stage] || stage || "—";
}

function renderReceptionModule() {
  const rows = state.receptionRows;
  const openRows = rows.filter((row) => row.status === "active");
  const exitedRows = rows.filter((row) => row.stage === "exit");
  const completedDockTimes = exitedRows
    .filter((row) => row.dock_at && row.exit_at)
    .map((row) => (new Date(row.exit_at) - new Date(row.dock_at)) / 60000)
    .filter((minutes) => Number.isFinite(minutes) && minutes >= 0);
  const averageMinutes = completedDockTimes.length
    ? Math.round(completedDockTimes.reduce((sum, value) => sum + value, 0) / completedDockTimes.length)
    : null;

  $("receptionAtGate").textContent = String(openRows.filter((row) => row.stage === "gate").length);
  $("receptionAtDock").textContent = String(openRows.filter((row) => row.stage === "dock").length);
  $("receptionExits").textContent = String(exitedRows.length);
  $("receptionAverageDock").textContent = averageMinutes == null ? "—" : `${averageMinutes} min`;

  const storeById = new Map(state.visibleStores.map((store) => [String(store.id), store]));
  const summaryCounts = new Map();
  rows.forEach((row) => {
    const key = String(row.store_id);
    const count = summaryCounts.get(key) || { total: 0, gate: 0, dock: 0, exit: 0 };
    count.total += 1;
    if (row.status === "active" && row.stage === "gate") count.gate += 1;
    if (row.status === "active" && row.stage === "dock") count.dock += 1;
    if (row.stage === "exit") count.exit += 1;
    summaryCounts.set(key, count);
  });
  const summaryTable = $("receptionSummaryTable");
  if (summaryTable) {
    summaryTable.innerHTML = state.visibleStores.map((store) => {
      const count = summaryCounts.get(String(store.id)) || { total: 0, gate: 0, dock: 0, exit: 0 };
      const region = state.regions.find((item) => String(item.id) === String(store.region_id));
      return `<tr><td>${escapeReceptionHtml(store.name)}</td><td>${escapeReceptionHtml(region?.name || "—")}</td><td>${count.total}</td><td>${count.gate}</td><td>${count.dock}</td><td>${count.exit}</td></tr>`;
    }).join("") || '<tr><td colspan="6">No hay ubicaciones dentro de tu alcance.</td></tr>';
  }

  const queueTable = $("receptionQueueTable");
  if (queueTable) {
    const queueRows = openRows.filter((row) => ["gate", "dock"].includes(row.stage));
    queueTable.innerHTML = queueRows.map((row) => {
      const store = storeById.get(String(row.store_id));
      const nextStage = row.stage === "gate" ? "dock" : "exit";
      const actionLabel = row.stage === "gate" ? "Pasar a muelle" : "Registrar salida";
      const readOnly = false;
      const invoiceCell = row.stage === "dock" && !readOnly
        ? `<input class="reception-inline-input" data-reception-invoice="${escapeReceptionHtml(row.id)}" value="${escapeReceptionHtml(row.invoice_number || "")}" maxlength="100" aria-label="Factura de ${escapeReceptionHtml(row.unit)}">`
        : escapeReceptionHtml(row.invoice_number || "—");
      const photoLinks = registerPhotoGallery(
        (row.photo_paths || []).map((path, index) => ({
          url: state.receptionPhotoUrls.get(path),
          filename: `evidencia_${safeFilename(row.invoice_number || row.unit)}_${safeFilename(row.created_at)}_${index + 1}.jpg`,
          alt: `${row.provider} · ${row.unit}`,
        })),
        {
          store: store?.name || "Tienda",
          date: formatDateTime(row.gate_at || row.created_at),
          reference: row.invoice_number || row.unit,
        }
      ) || "—";
      return `<tr>
        <td>${escapeReceptionHtml(formatDateTime(row.gate_at || row.created_at))}</td>
        <td>${escapeReceptionHtml(store?.name || "—")}</td>
        <td>${escapeReceptionHtml(row.receiver || "—")}</td>
        <td>${escapeReceptionHtml(row.provider)}</td>
        <td>${escapeReceptionHtml(row.unit)}</td>
        <td>${escapeReceptionHtml(row.driver)}</td>
        <td>${invoiceCell}</td>
        <td>${photoLinks}</td>
        <td>${receptionStageLabel(row.stage)}</td>
        <td>${readOnly ? "Solo lectura" : `<button class="button button-soft" type="button" data-reception-advance="${escapeReceptionHtml(row.id)}" data-next-stage="${nextStage}">${actionLabel}</button>`}</td>
      </tr>`;
    }).join("") || '<tr><td colspan="9">No hay unidades esperando en portón o muelle.</td></tr>';
  }

  const historyTable = $("receptionHistoryTable");
  if (historyTable) {
    historyTable.innerHTML = [...rows].reverse().map((row) => {
      const store = storeById.get(String(row.store_id));
      const photoLinks = registerPhotoGallery(
        (row.photo_paths || []).map((path, index) => ({
          url: state.receptionPhotoUrls.get(path),
          filename: `evidencia_${safeFilename(row.invoice_number || row.unit)}_${safeFilename(row.created_at)}_${index + 1}.jpg`,
          alt: `${row.provider} · ${row.unit}`,
        })),
        {
          store: store?.name || "Tienda",
          date: formatDateTime(row.gate_at || row.created_at),
          reference: row.invoice_number || row.unit,
        }
      ) || "—";
      return `<tr>
        <td>${escapeReceptionHtml(formatDateTime(row.gate_at || row.created_at))}</td>
        <td>${escapeReceptionHtml(store?.name || "—")}</td>
        <td>${escapeReceptionHtml(row.provider)}</td>
        <td>${escapeReceptionHtml(row.unit)}</td>
        <td>${escapeReceptionHtml([row.driver, row.driver_identity].filter(Boolean).join(" · "))}</td>
        <td>${escapeReceptionHtml(row.invoice_number || "—")}</td>
        <td>${escapeReceptionHtml(row.seals || "—")}</td>
        <td>${escapeReceptionHtml(receptionStageLabel(row.stage))}${row.status === "cancelled" ? " · Anulado" : ""}</td>
        <td>${photoLinks}</td>
        <td>${escapeReceptionHtml(row.created_by_name || "—")}</td>
      </tr>`;
    }).join("") || '<tr><td colspan="11">No hay operaciones para el período seleccionado.</td></tr>';
  }
}

async function loadReceptionModule() {
  if (!state.profile) return;
  const role = state.profile.role;
  const inspector = role === "inspector";
  document.querySelectorAll("[data-reception-tab]").forEach((button) => {
    button.hidden = false;
  });
  if (inspector) {
    const storeSelect = $("receptionEntryStore");
    if (storeSelect) {
      storeSelect.value = String(state.profile.store_id || "");
      storeSelect.disabled = true;
    }
    $("receptionActor").value = getActorName();
    const activeTab = document.querySelector("[data-reception-tab].active")?.dataset.receptionTab;
    setReceptionTab(
      !activeTab || activeTab === "summary"
        ? "gate"
        : ["new", "gate", "history"].includes(activeTab)
          ? activeTab
          : "gate"
    );
  }

  const fromDate = $("receptionDateFrom");
  const toDate = $("receptionDateTo");
  if (fromDate && !fromDate.value) fromDate.value = todayISO();
  if (toDate && !toDate.value) toDate.value = todayISO();
  const status = $("receptionStatus");
  status.textContent = "Consultando operaciones...";
  const regionId = $("receptionRegionFilter")?.value || "";
  const selectedStoreId = $("receptionStoreFilter")?.value || "";
  const stores = getStoresForRegion(regionId).filter(
    (store) => !selectedStoreId || String(store.id) === selectedStoreId
  );
  if (!stores.length) {
    state.receptionRows = [];
    renderReceptionModule();
    status.textContent = "No hay ubicaciones dentro del alcance seleccionado.";
    return;
  }

  const rows = [];
  const pageSize = 1000;
  let loadError = null;
  for (let offset = 0; ; offset += pageSize) {
    let query = sb
      .from("reception_movements")
        .select("id, store_id, receiver, provider, unit, driver, driver_identity, invoice_number, seals, observations, photo_paths, status, stage, gate_at, dock_at, exit_at, created_at, created_by_name")
      .in("store_id", stores.map((store) => store.id))
      .order("created_at", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (fromDate?.value) {
      query = query.gte("created_at", new Date(`${fromDate.value}T00:00:00`).toISOString());
    }
    if (toDate?.value) {
      query = query.lte("created_at", new Date(`${toDate.value}T23:59:59.999`).toISOString());
    }
    const { data, error } = await query;
    if (error) {
      loadError = error;
      break;
    }
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  if (loadError) {
    state.receptionRows = [];
    renderReceptionModule();
    status.textContent = `No se pudieron cargar las operaciones: ${loadError.message}`;
    return;
  }
  state.receptionRows = rows;
  const visibleRows = rows.slice(0, 100);
  const photoPaths = [...new Set(visibleRows.flatMap((row) => row.photo_paths || []))];
  state.receptionPhotoUrls = new Map();
  if (photoPaths.length) {
    const { data, error } = await sb.storage
      .from(RONDA_STORAGE_BUCKET)
      .createSignedUrls(photoPaths, 3600);
    if (error) {
      console.error("No se pudieron firmar las fotos de recepción:", error);
    } else {
      (data || []).forEach((item) => {
        if (item.path && item.signedUrl) state.receptionPhotoUrls.set(item.path, item.signedUrl);
      });
    }
  }
  renderReceptionModule();
  status.textContent = `${state.receptionRows.length} operación(es) en el período seleccionado.`;
}

async function submitReceptionMovement(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const submitButton = $("receptionSubmitBtn");
  const errorEl = $("receptionFormError");
  if (errorEl) {
    errorEl.hidden = true;
    errorEl.textContent = "";
  }
  const fail = (message, fieldId) => {
    if (errorEl) {
      errorEl.textContent = message;
      errorEl.hidden = false;
    }
    const field = fieldId ? $(fieldId) : null;
    field?.classList.add("invalid");
    field?.scrollIntoView({ behavior: "smooth", block: "center" });
    field?.focus({ preventScroll: true });
    return false;
  };
  form.querySelectorAll(".invalid").forEach((field) => field.classList.remove("invalid"));
  const storeId = Number($("receptionEntryStore")?.value || 0);
  if (!storeId || !state.visibleStores.some((store) => Number(store.id) === storeId)) {
    return fail("Selecciona una ubicación dentro de tu alcance.", "receptionEntryStore");
  }
  const arrivalValue = $("receptionArrivalAt")?.value || "";
  const arrivalAt = new Date(arrivalValue);
  if (!arrivalValue || Number.isNaN(arrivalAt.getTime()) || arrivalAt.getTime() > Date.now()) {
    return fail("Indica una fecha y hora de llegada válida, no futura.", "receptionArrivalAt");
  }
  const requiredTextFields = [
    ["receptionReceiver", "Receptor"],
    ["receptionProvider", "Proveedor"],
    ["receptionUnit", "Unidad / placa"],
    ["receptionDriver", "Conductor"],
    ["receptionDriverIdentity", "Identificación del conductor"],
    ["receptionInvoice", "Factura / guía"],
  ];
  const missingField = requiredTextFields.find(([id]) => !$(id)?.value.trim());
  if (missingField) return fail(`${missingField[1]} es obligatorio.`, missingField[0]);
  if (!/^[a-z0-9]{5,7}$/i.test($("receptionUnit").value.trim())) {
    return fail("La placa debe tener 5–7 caracteres alfanuméricos.", "receptionUnit");
  }
  const sealStatus = $("receptionSealStatus")?.value;
  const sealNumber = $("receptionSeals")?.value.trim();
  if (!sealStatus || (["intact", "broken"].includes(sealStatus) && !sealNumber)) {
    return fail("Selecciona el estado del precinto y registra su número si lo trae.", "receptionSealStatus");
  }
  const needsEvidence = $("receptionIssue")?.value === "true" || ["broken", "missing"].includes(sealStatus);
  const observations = $("receptionNotes")?.value.trim() || "";
  const files = Array.from($("receptionPhotos")?.files || []);
  if (needsEvidence && observations.length < 15) {
    return fail("Describe la novedad en al menos 15 caracteres.", "receptionNotes");
  }
  if (needsEvidence && files.length < 1) {
    return fail("Adjunta al menos una foto de evidencia.", "receptionPhotos");
  }
  if (files.length > RONDA_MAX_PHOTOS) {
    return fail(`Puedes adjuntar un máximo de ${RONDA_MAX_PHOTOS} fotos.`, "receptionPhotos");
  }
  if (files.some((file) =>
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 5 * 1024 * 1024
  )) {
    return fail("Usa fotos JPG, PNG o WEBP de hasta 5 MB cada una.", "receptionPhotos");
  }
  if (files.reduce((total, file) => total + file.size, 0) > RONDA_MAX_TOTAL_BYTES) {
    return fail("El conjunto de fotos supera el límite permitido.", "receptionPhotos");
  }
  if (files.length && !window.crypto?.randomUUID) {
    return fail("Este navegador no permite generar nombres seguros para las fotos.", "receptionPhotos");
  }

  if (submitButton) {
    submitButton.disabled = true;
    submitButton.textContent = "Guardando...";
  }
  const uploadedPaths = [];
  const removeUploadedPhotos = async () => {
    if (!uploadedPaths.length) return;
    const { error } = await sb.storage.from(RONDA_STORAGE_BUCKET).remove(uploadedPaths);
    if (error) {
      console.error("No se pudieron retirar fotos de una llegada que no se guardó:", error);
      showToast(`La llegada falló y algunas fotos temporales no se eliminaron: ${error.message}`);
    } else {
      uploadedPaths.length = 0;
    }
  };
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: duplicates, error: duplicateError } = await sb
      .from("reception_movements")
      .select("id")
      .eq("store_id", storeId)
      .eq("provider", $("receptionProvider").value.trim())
      .eq("invoice_number", $("receptionInvoice").value.trim())
      .eq("status", "active")
      .gte("created_at", since)
      .limit(1);
    if (duplicateError) throw duplicateError;
    if (duplicates?.length) {
      fail("Ya existe una recepción activa con esa factura, tienda y proveedor en las últimas 24 horas.", "receptionInvoice");
      return;
    }
    for (const file of files) {
      const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
      const path = `reception/${storeId}/${window.crypto.randomUUID()}.${extension}`;
      const { error } = await sb.storage
        .from(RONDA_STORAGE_BUCKET)
        .upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw error;
      uploadedPaths.push(path);
    }

    const { error } = await sb.from("reception_movements").insert({
      store_id: storeId,
      receiver: $("receptionReceiver").value.trim(),
      gate_at: arrivalAt.toISOString(),
      provider: $("receptionProvider").value.trim(),
      unit: $("receptionUnit").value.trim(),
      driver: $("receptionDriver").value.trim(),
      driver_identity: $("receptionDriverIdentity").value.trim(),
      invoice_number: $("receptionInvoice").value.trim(),
      seals: sealNumber || null,
      seal_status: sealStatus,
      has_difference: $("receptionIssue").value === "true",
      observations: observations || null,
      photo_paths: uploadedPaths,
    });
    if (error) throw error;
    uploadedPaths.length = 0;
    showToast("Llegada registrada en portón.");
  } catch (error) {
    await removeUploadedPhotos();
    fail(`Error registrando la llegada: ${error.message}`, null);
    return;
  } finally {
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = "Registrar llegada";
    }
  }
  try {
    form?.reset();
    $("receptionArrivalAt").value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
      .toISOString().slice(0, 16);
    updateReceptionFormValidity();
    $("receptionActor").value = getActorName();
    if (state.profile?.role === "inspector") {
      $("receptionEntryStore").value = String(state.profile.store_id);
      $("receptionEntryStore").disabled = true;
    }
    setReceptionTab("gate");
    await loadReceptionModule();
  } catch (error) {
    console.error("La llegada se guardó, pero no se pudo actualizar la vista:", error);
    showToast("Llegada registrada. No se pudo actualizar la lista; pulsa Actualizar.");
  }
}

function updateReceptionFormValidity() {
  const form = $("receptionForm");
  const button = $("receptionSubmitBtn");
  if (!form || !button || button.textContent === "Guardando...") return;
  const arrival = new Date($("receptionArrivalAt")?.value || "");
  const sealStatus = $("receptionSealStatus")?.value;
  const needsEvidence = $("receptionIssue")?.value === "true" || ["broken", "missing"].includes(sealStatus);
  const files = Array.from($("receptionPhotos")?.files || []);
  const requiredIds = [
    "receptionReceiver", "receptionProvider", "receptionUnit", "receptionDriver",
    "receptionDriverIdentity", "receptionInvoice",
  ];
  const textValid = requiredIds.every((id) => $(id)?.value.trim());
  const placaValid = /^[a-z0-9]{5,7}$/i.test($("receptionUnit")?.value.trim() || "");
  const sealValid = Boolean(sealStatus) &&
    (!["intact", "broken"].includes(sealStatus) || Boolean($("receptionSeals")?.value.trim()));
  const evidenceValid = !needsEvidence ||
    (files.length > 0 && ($("receptionNotes")?.value.trim().length || 0) >= 15);
  const filesValid = files.every((file) =>
    ["image/jpeg", "image/png", "image/webp"].includes(file.type) &&
    file.size <= 5 * 1024 * 1024
  );
  const dateValid = !Number.isNaN(arrival.getTime()) && arrival.getTime() <= Date.now();
  button.disabled = !form.checkValidity() || !textValid || !placaValid ||
    !sealValid || !evidenceValid || !filesValid || !dateValid;
}

async function advanceReceptionMovement(movementId, nextStage) {
  const current = state.receptionRows.find((row) => String(row.id) === String(movementId));
  if (!current) return showToast("La operación ya no está disponible. Actualiza la lista.");
  if (!["dock", "gate"].includes(current.stage) ||
      (current.stage === "gate" && nextStage !== "dock") ||
      (current.stage === "dock" && nextStage !== "exit")) {
    return showToast("La operación ya cambió de etapa. Actualiza la lista.");
  }
  const update = { stage: nextStage };
  if (nextStage === "exit") {
    if (!current.gate_at || Date.now() < new Date(current.gate_at).getTime()) {
      return showToast("No se puede registrar salida antes de la llegada.");
    }
    const invoice = document.querySelector(`[data-reception-invoice="${CSS.escape(String(movementId))}"]`)?.value.trim();
    if (!invoice) return showToast("Registra el número de factura antes de dar salida.");
    update.invoice_number = invoice;
  }
  const { data, error } = await sb
    .from("reception_movements")
    .update(update)
    .eq("id", movementId)
    .eq("stage", current.stage)
    .eq("status", "active")
    .select("id");
  if (error) return showToast(`No se pudo avanzar la operación: ${error.message}`);
  if (!data?.length) return showToast("La operación cambió o no tienes permiso. Actualiza la lista.");
  showToast(nextStage === "dock" ? "Unidad recibida en muelle." : "Salida registrada.");
  await loadReceptionModule();
}

function exportReceptionCsv() {
  const columns = [
    ["created_at", "Ingreso"],
    ["store", "Ubicación"],
    ["receiver", "Receptor"],
    ["provider", "Proveedor"],
    ["unit", "Unidad"],
    ["driver", "Chofer"],
    ["driver_identity", "Cédula"],
    ["invoice_number", "Factura"],
    ["seals", "Precintos"],
    ["stage", "Etapa"],
    ["created_by_name", "Registrado por"],
  ];
  const storeById = new Map(state.visibleStores.map((store) => [String(store.id), store.name]));
  const csvCell = (value) => {
    let text = String(value ?? "");
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csv = [
    columns.map(([, label]) => csvCell(label)).join(","),
    ...state.receptionRows.map((row) => columns.map(([key]) => {
      const value = key === "store"
        ? storeById.get(String(row.store_id)) || ""
        : key === "created_at"
          ? formatDateTime(row.gate_at || row.created_at)
          : key === "stage"
            ? receptionStageLabel(row.stage)
            : row[key];
      return csvCell(value);
    }).join(",")),
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `recepcion-${todayISO()}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function canEditSchedule() {
  return hasAnyRole(["admin", "coordinator", "supervisor"]);
}

function setNavigationMenuOpen(open) {
  const workspace = document.querySelector(".workspace");
  const sidebar = $("sidebar");
  const scrim = $("scrim");
  const toggle = $("menuToggle");
  const isMobile = window.matchMedia("(max-width: 760px)").matches;

  if (isMobile) {
    sidebar?.classList.toggle("open", open);
    scrim?.classList.toggle("visible", open);
    workspace?.classList.remove("sidebar-collapsed");
  } else {
    workspace?.classList.toggle("sidebar-collapsed", !open);
    sidebar?.classList.remove("open");
    scrim?.classList.remove("visible");
  }
  toggle?.setAttribute("aria-expanded", String(open));
}

function closeNavigationMenu() {
  setNavigationMenuOpen(false);
}

function applyRolePermissions() {
  const role = normalizeRole(state.profile.role);
  state.profile.role = role;
  const permissionsRole = role === "super_admin" ? "admin" : role;
  document.querySelectorAll(".nav-link, .sidebar-group-label").forEach((el) => {
    el.style.display = "";
  });
  document.querySelectorAll(".page").forEach((page) => page.classList.remove("active"));
  $("page-dashboard")?.classList.add("active");
  setActiveNav("dashboard");
  document.documentElement.dataset.role = role;
  const personalColor = /^#[0-9a-f]{6}$/i.test(state.profile.ui_color || "")
    ? state.profile.ui_color
    : "";
  if (personalColor) {
    document.documentElement.style.setProperty("--deep", personalColor);
    document.documentElement.style.setProperty("--teal", personalColor);
    document.documentElement.style.setProperty("--mint", `color-mix(in srgb, ${personalColor} 12%, white)`);
  } else {
    document.documentElement.style.removeProperty("--deep");
    document.documentElement.style.removeProperty("--teal");
    document.documentElement.style.removeProperty("--mint");
  }
  const usesVioletAdminTheme = isAdminRole(role) && state.profile.ui_theme === "admin-violet";
  if (usesVioletAdminTheme) {
    document.documentElement.dataset.theme = "admin-violet";
  } else {
    delete document.documentElement.dataset.theme;
  }
  const themeColor = getComputedStyle(document.documentElement)
    .getPropertyValue("--deep")
    .trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themeColor);

  const userNameEl = $("userName");
  const userScopeEl = $("userScope");
  const avatarEl = $("userAvatar");
  if (userNameEl) userNameEl.textContent = state.profile.full_name || state.profile.username;
  if (userScopeEl) userScopeEl.textContent = ROLE_LABELS[role] || role;
  if (avatarEl) avatarEl.textContent = (state.profile.full_name || state.profile.username || "R")[0].toUpperCase();
  if ($("rondaActorName")) $("rondaActorName").value = getActorName();
  if ($("storeOperationActor")) $("storeOperationActor").value = getActorName();

  const showUsers = hasAnyRole(["admin", "coordinator", "supervisor"], role);
  const usersNav = document.querySelector('.nav-link[data-page="usuarios"]');
  if (usersNav) usersNav.style.display = showUsers ? "" : "none";
  const roleOnlyPages = {
    "panel-coordinador": ["admin", "coordinator"],
    planificacion: ["admin", "coordinator"],
    "visitas-cecom": ["admin", "cecom", "gerente", "manager", "national_manager", "gerente_nacional"],
    "visitas-imprevistas": ["admin", "cecom", "coordinator", "supervisor", "operator", "gerente", "manager", "national_manager", "gerente_nacional"],
    notificaciones: ["admin", "cecom", "coordinator", "supervisor", "operator", "gerente", "manager", "national_manager", "gerente_nacional"],
  };
  document.querySelectorAll(".nav-link[data-nav-group]").forEach((link) => {
    const allowed = roleOnlyPages[link.dataset.page];
    if (allowed) link.style.display = allowed.includes(permissionsRole) ? "" : "none";
  });
  const supervisorAlert = $("visitSupervisorAlert");
  if (supervisorAlert && role !== "supervisor") supervisorAlert.hidden = true;
  if (role === "inspector") {
    const allowedPages = ["recepcion"];
    document.querySelectorAll(".nav-link").forEach((el) => {
      el.style.display = allowedPages.includes(el.dataset.page) ? "" : "none";
    });
    document.querySelectorAll(".sidebar-group-label").forEach((el) => {
      el.style.display = "none";
    });
  }
  if (role === "cecom_operator") {
    const allowedPages = ["recepcion", "rondas"];
    document.querySelectorAll(".nav-link").forEach((el) => {
      el.style.display = allowedPages.includes(el.dataset.page) ? "" : "none";
    });
    document.querySelectorAll(".sidebar-group-label").forEach((el) => {
      el.style.display = "none";
    });
  }
  const presenceHeader = $("userPresenceHeader");
  if (presenceHeader) presenceHeader.style.display = isAdminRole(role) ? "" : "none";

  if (role === "operator") {
    ["dashboard", "afluencia", "pernocta", "historial"].forEach((p) => {
      const el = document.querySelector(`.nav-link[data-page="${p}"]`);
      if (el) el.style.display = "none";
    });
    switchPage("registros", "CLI-CNT");
  }

  const capEditor = $("fuelCapacityEditor");
  if (capEditor) {
    capEditor.style.display = hasAnyRole(["admin", "coordinator", "supervisor"], role) ? "block" : "none";
  }

  const operationHistoryPanel = $("storeOperationEventHistoryPanel");
  if (operationHistoryPanel) {
    operationHistoryPanel.style.display =
      hasAnyRole(["admin", "cecom", "coordinator"], role) ? "" : "none";
  }
  const canViewStoreOperationCounts = hasAnyRole(["admin", "cecom", "coordinator"], role);
  ["dashStoreOpened", "dashStorePreopening", "dashStoreClosed"].forEach((id) => {
    const metricCard = $(id)?.closest(".metric-card");
    if (metricCard) metricCard.style.display = canViewStoreOperationCounts ? "" : "none";
  });
  const dashboardOperationPanel = $("dashboardStoreEventsPanel");
  if (dashboardOperationPanel) {
    dashboardOperationPanel.style.display =
      hasAnyRole(["admin", "cecom", "coordinator"], role) ? "" : "none";
  }
  const operationNotificationsPanel = $("storeOperationNotificationsPanel");
  if (operationNotificationsPanel) {
    operationNotificationsPanel.style.display =
      hasAnyRole(["admin", "cecom", "coordinator"], role) ? "" : "none";
  }
  document.querySelectorAll(".sidebar-group-label[data-nav-group]").forEach((label) => {
    const group = label.dataset.navGroup;
    const hasVisibleLink = [...document.querySelectorAll(`.nav-link[data-nav-group="${group}"]`)]
      .some((link) => link.style.display !== "none");
    label.style.display = hasVisibleLink ? "" : "none";
  });

  const schedAdmin = $("scheduleAdminCard");
  if (schedAdmin) {
    schedAdmin.style.display = canEditSchedule() ? "" : "none";
  }

  const triggerBtn = $("alarmTriggerBtn");
  if (triggerBtn) {
    triggerBtn.style.display = hasAnyRole(["admin", "cecom"], role) ? "" : "none";
  }

  const canAdminister = isAdminRole(role);
  if ($("editUserCard")) $("editUserCard").style.display = canAdminister ? "" : "none";
  if ($("storeAdminCard")) $("storeAdminCard").style.display = canAdminister ? "" : "none";
  if ($("usersTabEditar")) $("usersTabEditar").style.display = canAdminister ? "" : "none";
  if ($("usersTabTiendas")) $("usersTabTiendas").style.display = canAdminister ? "" : "none";
  if ($("clearOperationalDataPanel")) {
    $("clearOperationalDataPanel").style.display = canAdminister ? "" : "none";
  }
  if ($("operationalArchivesPanel")) {
    $("operationalArchivesPanel").style.display = canAdminister ? "" : "none";
  }

  const isMonday = new Date().getDay() === 1;
  if (isMonday && hasAnyRole(["admin", "cecom", "operator", "supervisor", "coordinator"], role)) {
    $("alarmBanner")?.classList.add("show");
  }
  if (role === "inspector") {
    switchPage("recepcion");
  }
  if (role === "supervisor") window.loadSupervisorVisitAlert?.();
  window.subscribeVisitWorkflow?.();
}

async function loadCatalogs() {
  const [
    { data: regions, error: regionsError },
    { data: stores, error: storesError },
  ] = await Promise.all([
    sb.from("regions").select("*").order("id"),
    sb.from("stores").select("*").order("name"),
  ]);
  if (regionsError || storesError) {
    const error = regionsError || storesError;
    console.error("Error cargando regiones o tiendas:", error);
    state.regions = [];
    state.stores = [];
    state.visibleStores = [];
    showToast("No se pudo cargar tu alcance de tiendas. Actualiza la página.");
    populateSelects();
    return;
  }

  const role = state.profile.role;
  const catalogStores = stores || [];
  if (hasAnyRole(["admin", "cecom"], role)) {
    state.visibleStores = [...catalogStores];
  } else if (role === "coordinator") {
    state.visibleStores = catalogStores.filter(
      (s) => String(s.region_id) === String(state.profile.region_id)
    );
  } else {
    state.visibleStores = catalogStores.filter(
      (s) => String(s.id) === String(state.profile.store_id)
    );
  }

  state.regions = regions || [];
  // Keep all client-side store lookups inside the authenticated user's scope.
  state.stores = [...state.visibleStores];
  const sidebarStatus = $("sidebarStatus");
  if (sidebarStatus) {
    const count = state.visibleStores.length;
    sidebarStatus.innerHTML =
      `<span class="online-dot"></span> Supabase · ${count} ubicación${count === 1 ? "" : "es"}`;
  }
  populateSelects();
  populateHistoryFilters();
  populateScopedStoreFilters("rondaRegion", "rondaStoreFilter");
  populateScopedStoreFilters("storeOperationRegion", "storeOperationStoreFilter");
  setCurrentUserStoreDefault("rondaStore");
  setCurrentUserStoreDefault("storeOperationStore");
}

function getStoresForRegion(regionId = "") {
  if (!regionId) return state.visibleStores;
  return state.visibleStores.filter(
    (store) => String(store.region_id) === String(regionId)
  );
}

function getAssignableStoresForRole(role, regionId = "") {
  const stores = getStoresForRegion(regionId);
  return stores;
}

function populateScopedStoreFilters(regionSelectId, storeSelectId) {
  const regionSelect = $(regionSelectId);
  const storeSelect = $(storeSelectId);
  if (!regionSelect || !storeSelect) return;

  const previousRegion = regionSelect.value;
  const previousStore = storeSelect.value;
  const regionIds = [...new Set(state.visibleStores.map((store) => String(store.region_id)))];
  regionSelect.replaceChildren(new Option("Todas las regiones", ""));
  regionIds.forEach((regionId) => {
    const region = state.regions.find((item) => String(item.id) === regionId);
    if (region) regionSelect.add(new Option(region.name, String(region.id)));
  });
  if (regionIds.includes(previousRegion)) regionSelect.value = previousRegion;

  const stores = getStoresForRegion(regionSelect.value);
  storeSelect.replaceChildren(new Option("Todas las tiendas", ""));
  stores.forEach((store) => storeSelect.add(new Option(store.name, String(store.id))));
  if (stores.some((store) => String(store.id) === previousStore)) {
    storeSelect.value = previousStore;
  }
}

function setCurrentUserStoreDefault(selectId) {
  const select = $(selectId);
  const storeId = state.profile?.store_id;
  if (select && storeId && state.visibleStores.some((store) => String(store.id) === String(storeId))) {
    select.value = String(storeId);
  }
}

function populateStoreFilter(selectId, regionSelectId) {
  const select = $(selectId);
  if (!select) return;

  const selectedStoreId = select.value;
  const stores = getStoresForRegion($(regionSelectId)?.value || "");
  select.innerHTML =
    `<option value="">Todas</option>` +
    stores.map((store) => `<option value="${store.id}">${store.name}</option>`).join("");

  if (stores.some((store) => String(store.id) === selectedStoreId)) {
    select.value = selectedStoreId;
  }
}

function populateHistoryFilters() {
  const regionSelect = $("historyRegion");
  const storeSelect = $("historyStore");
  if (!regionSelect || !storeSelect) return;

  const previousRegion = regionSelect.value;
  regionSelect.replaceChildren(new Option("Todas", ""));
  [...new Set(state.visibleStores.map((store) => String(store.region_id)))]
    .forEach((regionId) => {
      const region = state.regions.find((item) => String(item.id) === regionId);
      if (region) regionSelect.add(new Option(region.name, region.id));
    });
  if ([...regionSelect.options].some((option) => option.value === previousRegion)) {
    regionSelect.value = previousRegion;
  }
  populateHistoryStoreFilter();

}

function populateHistoryStoreFilter() {
  const select = $("historyStore");
  if (!select) return;
  const previousStore = select.value;
  select.replaceChildren(new Option("Todas", ""));
  const stores = getStoresForRegion($("historyRegion")?.value || "");
  stores.forEach((store) => select.add(new Option(store.name, store.id)));
  if (stores.some((store) => String(store.id) === previousStore)) {
    select.value = previousStore;
  }
}

function historyDetailText(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return String(value ?? "");
  }
  return Object.entries(value)
    .map(([key, item]) => {
      const label = key.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
      const text = item && typeof item === "object" ? JSON.stringify(item) : String(item ?? "");
      return `${label}: ${text}`;
    })
    .join(" | ");
}

function renderHistoryRows(rows) {
  const tbody = $("historyTable");
  if (!tbody) return;
  tbody.replaceChildren();
  if (!rows.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 8;
    td.textContent = "No hay registros con estos filtros.";
    tr.append(td);
    tbody.append(tr);
    return;
  }

  rows.slice(0, 50).forEach((row) => {
    const tr = document.createElement("tr");
    const values = [
      row.date,
      row.module,
      row.region,
      row.store,
      row.recordedBy || "—",
      row.status,
      row.liters,
      row.detail,
    ];
    values.forEach((value, index) => {
      const td = document.createElement("td");
      td.textContent = String(value ?? "");
      if (index === 7) td.className = "history-detail";
      tr.append(td);
    });
    tbody.append(tr);
  });
}

async function loadHistoryModule() {
  const status = $("historyStatus");
  const meta = $("historyResultMeta");
  const exportButton = $("historyExportBtn");
  const applyButton = $("historyApplyBtn");
  if (!status || !exportButton) return;

  const fromDate = $("historyDateFrom")?.value || "";
  const toDate = $("historyDateTo")?.value || "";
  const selectedModule = $("historyModule")?.value || "all";
  const regionId = $("historyRegion")?.value || "";
  const selectedStoreId = $("historyStore")?.value || "";
  state.historyRows = [];
  exportButton.disabled = true;
  $("historyDownloadFallbackWrap")?.setAttribute("hidden", "");
  if (state.historyDownloadUrl) {
    URL.revokeObjectURL(state.historyDownloadUrl);
    state.historyDownloadUrl = "";
  }

  if (fromDate && toDate && fromDate > toDate) {
    status.textContent = "La fecha “Desde” no puede ser posterior a “Hasta”.";
    if (meta) meta.textContent = "Rango de fechas inválido";
    renderHistoryRows([]);
    return;
  }

  const scopedStores = getStoresForRegion(regionId).filter(
    (store) => !selectedStoreId || String(store.id) === selectedStoreId
  );
  if (!scopedStores.length) {
    state.historyRows = [];
    renderHistoryRows([]);
    if (meta) meta.textContent = "0 registros";
    exportButton.disabled = true;
    status.textContent = "No hay tiendas dentro del alcance seleccionado.";
    return;
  }

  if (applyButton) applyButton.disabled = true;
  exportButton.disabled = true;
  status.textContent = "Consultando registros...";
  state.historyRows = [];
  renderHistoryRows([]);

  try {
    const storeIds = scopedStores.map((store) => store.id);
    const storeById = new Map(scopedStores.map((store) => [String(store.id), store]));
    const regionById = new Map(state.regions.map((region) => [String(region.id), region.name]));
    const resultRows = [];
    const fromTimestamp = fromDate ? new Date(`${fromDate}T00:00:00`).toISOString() : null;
    const toTimestamp = toDate ? new Date(`${toDate}T23:59:59.999`).toISOString() : null;

    const formModuleCodes = ["CLI-CNT", "HUR-REG", "CON-REG"];
    if (selectedModule === "all" || formModuleCodes.includes(selectedModule)) {
      const { data: templates, error: templatesError } = await sb
        .from("form_templates")
        .select("id,code,name")
        .in("code", ["CLI-CNT", "HUR-REG", "CON-REG"]);
      if (templatesError) throw templatesError;

      const includedTemplates = (templates || []).filter((template) =>
        selectedModule === "all" || template.code === selectedModule
      );
      const templateIds = includedTemplates.map((template) => template.id);
      const templateById = new Map(includedTemplates.map((template) => [String(template.id), template]));

      if (templateIds.length) {
        const pageSize = 1000;
        for (let offset = 0; ; offset += pageSize) {
          let query = sb
            .from("form_submissions")
            .select("template_id, store_id, answers_json, submitted_at, status, submitted_by_name")
            .in("template_id", templateIds)
            .in("store_id", storeIds)
            .order("submitted_at", { ascending: false })
            .range(offset, offset + pageSize - 1);
          if (fromTimestamp) query = query.gte("submitted_at", fromTimestamp);
          if (toTimestamp) query = query.lte("submitted_at", toTimestamp);

          const { data, error } = await query;
          if (error) throw error;
          (data || []).forEach((record) => {
            const store = storeById.get(String(record.store_id));
            const template = templateById.get(String(record.template_id));
            if (!store || !template) return;
            resultRows.push({
              date: record.submitted_at || "",
              module: FORMAT_META[template.code]?.title || template.name || template.code,
              code: template.code,
              region: regionById.get(String(store.region_id)) || "",
              store: store.name,
              recordedBy: record.submitted_by_name || "—",
              status: record.status || "Enviado",
              liters: "",
              detail: historyDetailText(record.answers_json),
            });
          });
          if (!data || data.length < pageSize) break;
        }
      }
    }

    const cashExports = [
      {
        code: "ARQ",
        table: "cash_arqueos",
        columns:
          "store_id, arqueo_number, payment_reference, received_usd, received_bs, " +
          "visual_usd, visual_bs, opening_observation, visual_observation, received_by_name, " +
          "visual_by_name, status, created_at",
        orderColumn: "created_at",
        module: "Arqueos de Caja",
        recordedBy: (record) => [
          record.received_by_name,
          record.visual_by_name ? `Visual: ${record.visual_by_name}` : "",
        ].filter(Boolean).join(" / "),
        detail: (record) => [
          `Arqueo: ${record.arqueo_number}`,
          `Referencia: ${record.payment_reference}`,
          `Recibido: ${formatCashAmount(record.received_usd, "$")} / ${formatCashAmount(record.received_bs, "Bs")}`,
          `Visual: ${record.visual_usd == null
            ? "Pendiente"
            : `${formatCashAmount(record.visual_usd, "$")} / ${formatCashAmount(record.visual_bs, "Bs")}`}`,
          record.opening_observation ? `Obs. recepción: ${record.opening_observation}` : "",
          record.visual_observation ? `Obs. visual: ${record.visual_observation}` : "",
        ].filter(Boolean).join(" | "),
      },
      {
        code: "VALIJA",
        table: "cash_valijas",
        columns:
          "store_id, seal_number, supervisor_name, retired_usd, retired_bs, " +
          "delivered_usd, delivered_bs, withdrawal_observation, delivery_observation, " +
          "retired_by_name, delivered_by_name, status, created_at",
        orderColumn: "created_at",
        module: "Control de valijas",
        recordedBy: (record) => [
          record.retired_by_name,
          record.delivered_by_name ? `Entrega: ${record.delivered_by_name}` : "",
        ].filter(Boolean).join(" / "),
        detail: (record) => [
          `Precinto: ${record.seal_number}`,
          `Supervisor: ${record.supervisor_name}`,
          `Retirado: ${formatCashAmount(record.retired_usd, "$")} / ${formatCashAmount(record.retired_bs, "Bs")}`,
          `Entregado: ${record.delivered_usd == null
            ? "Pendiente"
            : `${formatCashAmount(record.delivered_usd, "$")} / ${formatCashAmount(record.delivered_bs, "Bs")}`}`,
          record.withdrawal_observation ? `Obs. retiro: ${record.withdrawal_observation}` : "",
          record.delivery_observation ? `Obs. entrega: ${record.delivery_observation}` : "",
        ].filter(Boolean).join(" | "),
      },
    ];

    for (const cashModule of cashExports) {
      if (selectedModule !== "all" && selectedModule !== cashModule.code) continue;
      const pageSize = 1000;
      for (let offset = 0; ; offset += pageSize) {
        let query = sb
          .from(cashModule.table)
          .select(cashModule.columns)
          .in("store_id", storeIds)
          .order(cashModule.orderColumn, { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (fromTimestamp) query = query.gte(cashModule.orderColumn, fromTimestamp);
        if (toTimestamp) query = query.lte(cashModule.orderColumn, toTimestamp);

        const { data, error } = await query;
        if (error) throw error;
        (data || []).forEach((record) => {
          const store = storeById.get(String(record.store_id));
          if (!store) return;
          resultRows.push({
            date: record.created_at || "",
            module: cashModule.module,
            code: cashModule.code,
            region: regionById.get(String(store.region_id)) || "",
            store: store.name,
            recordedBy: cashModule.recordedBy(record) || "—",
            status: cashStatusLabel(record.status),
            liters: "",
            detail: cashModule.detail(record),
          });
        });
        if (!data || data.length < pageSize) break;
      }
    }

    if (selectedModule === "all" || selectedModule === "FUEL") {
      const pageSize = 1000;
      for (let offset = 0; ; offset += pageSize) {
        let query = sb
          .from("fuel_reports")
          .select("store_id, report_date, available_liters, reported_by_name")
          .in("store_id", storeIds)
          .order("report_date", { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (fromDate) query = query.gte("report_date", fromDate);
        if (toDate) query = query.lte("report_date", toDate);

        const { data, error } = await query;
        if (error) throw error;
        (data || []).forEach((record) => {
          const store = storeById.get(String(record.store_id));
          if (!store) return;
          resultRows.push({
            date: record.report_date || "",
            module: "Control de gasoil",
            code: "FUEL",
            region: regionById.get(String(store.region_id)) || "",
            store: store.name,
            recordedBy: record.reported_by_name || "—",
            status: "Reportado",
            liters: record.available_liters ?? "",
            detail: "Reporte semanal de combustible",
          });
        });
        if (!data || data.length < pageSize) break;
      }
    }

    if (selectedModule === "all" || selectedModule === "RECEPCION") {
      const pageSize = 1000;
      for (let offset = 0; ; offset += pageSize) {
        let query = sb
          .from("reception_movements")
          .select("store_id, provider, unit, driver, driver_identity, invoice_number, seals, stage, status, created_at, created_by_name")
          .in("store_id", storeIds)
          .order("created_at", { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (fromTimestamp) query = query.gte("created_at", fromTimestamp);
        if (toTimestamp) query = query.lte("created_at", toTimestamp);

        const { data, error } = await query;
        if (error) throw error;
        (data || []).forEach((record) => {
          const store = storeById.get(String(record.store_id));
          if (!store) return;
          resultRows.push({
            date: record.created_at || "",
            module: "Control de Recepción",
            code: "RECEPCION",
            region: regionById.get(String(store.region_id)) || "",
            store: store.name,
            recordedBy: record.created_by_name || "—",
            status: `${receptionStageLabel(record.stage)}${record.status === "cancelled" ? " · Anulado" : ""}`,
            liters: "",
            detail: [
              `Proveedor: ${record.provider}`,
              `Unidad: ${record.unit}`,
              `Chofer: ${record.driver} · ${record.driver_identity}`,
              record.invoice_number ? `Factura: ${record.invoice_number}` : "",
              record.seals ? `Precintos: ${record.seals}` : "",
            ].filter(Boolean).join(" | "),
          });
        });
        if (!data || data.length < pageSize) break;
      }
    }

    resultRows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    state.historyRows = resultRows;
    renderHistoryRows(resultRows);
    if (meta) {
      meta.textContent = `${resultRows.length.toLocaleString("es-VE")} registros; se muestran hasta 50 en la vista previa.`;
    }
    exportButton.disabled = resultRows.length === 0;
    status.textContent = resultRows.length
      ? `Se encontraron ${resultRows.length.toLocaleString("es-VE")} registros. La descarga incluirá todos los resultados y respetará tu alcance de tiendas.`
      : "No se encontraron registros con esos filtros. Deja las fechas vacías o amplía el rango para buscar en todo el historial.";
  } catch (error) {
    console.error("Error consultando historial:", error);
    status.textContent = `No se pudo consultar el historial: ${error.message || error}`;
    if (meta) meta.textContent = "Consulta fallida";
    state.historyRows = [];
    renderHistoryRows([]);
  } finally {
    if (applyButton) applyButton.disabled = false;
  }
}

const RONDA_STORAGE_BUCKET = "ronda-perimetral";
const RONDA_MAX_PHOTOS = 10;
const RONDA_MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const RONDA_MAX_TOTAL_BYTES = 30 * 1024 * 1024;

function setEmptyTableRow(tbody, message, columnCount) {
  if (!tbody) return;
  const row = document.createElement("tr");
  const cell = document.createElement("td");
  cell.colSpan = columnCount;
  cell.textContent = message;
  row.append(cell);
  tbody.replaceChildren(row);
}

function filteredStores(regionSelectId, storeSelectId) {
  const regionId = $(regionSelectId)?.value || "";
  const storeId = $(storeSelectId)?.value || "";
  return getStoresForRegion(regionId).filter(
    (store) => !storeId || String(store.id) === storeId
  );
}

function csvValue(value) {
  let text = String(value ?? "");
  if (/^\s*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function downloadCsv(filename, headings, rows) {
  const csv = [
    headings.map(csvValue).join(";"),
    ...rows.map((row) => row.map(csvValue).join(";")),
  ].join("\r\n");
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderRondaRows(rows, signedUrls) {
  const tbody = $("rondaTable");
  if (!tbody) return;
  tbody.replaceChildren();
  if (!rows.length) {
    setEmptyTableRow(tbody, "No hay rondas para los filtros seleccionados.", 6);
    return;
  }

  rows.slice(0, 50).forEach((record) => {
    const row = document.createElement("tr");
    const store = state.visibleStores.find((item) => String(item.id) === String(record.store_id));
    const values = [
      formatCashDate(record.created_at),
      store?.name || `Tienda ${record.store_id}`,
      record.created_by_name || "Usuario",
      record.condition === "con_novedad" ? "Con novedad" : "Sin novedad",
      record.observations || "—",
    ];
    values.forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    });
    const photosCell = document.createElement("td");
    const galleryButton = registerPhotoGallery(
      (record.photo_paths || []).map((path, index) => ({
        url: signedUrls.get(path),
        alt: `Ronda perimetral ${index + 1}`,
        filename: `evidencia_ronda_${safeFilename(store?.name || "tienda")}_${safeFilename(record.created_at)}_${index + 1}.jpg`,
      })),
      {
        store: store?.name || `Tienda ${record.store_id}`,
        date: formatCashDate(record.created_at),
        reference: record.condition === "con_novedad" ? "Con novedad" : "Ronda",
      }
    );
    if (galleryButton) photosCell.innerHTML = galleryButton;
    else photosCell.textContent = "Sin fotos disponibles";
    row.append(photosCell);
    tbody.append(row);
  });
}

async function loadRondasModule() {
  const status = $("rondaHistoryStatus");
  const meta = $("rondaHistoryMeta");
  const applyButton = $("rondaApplyFilters");
  const exportButton = $("rondaExportBtn");
  if (!status || !exportButton) return;
  state.rondaRows = [];
  exportButton.disabled = true;

  const fromDate = $("rondaDateFrom")?.value || "";
  const toDate = $("rondaDateTo")?.value || "";
  if (fromDate && toDate && fromDate > toDate) {
    status.textContent = "La fecha “Desde” no puede ser posterior a “Hasta”.";
    if (meta) meta.textContent = "Rango de fechas inválido";
    setEmptyTableRow($("rondaTable"), "Corrige el rango de fechas.", 6);
    return;
  }

  const stores = filteredStores("rondaRegion", "rondaStoreFilter");
  if (!stores.length) {
    status.textContent = "No hay tiendas dentro del alcance seleccionado.";
    if (meta) meta.textContent = "0 rondas";
    setEmptyTableRow($("rondaTable"), "No hay tiendas en este filtro.", 6);
    return;
  }

  if (applyButton) applyButton.disabled = true;
  status.textContent = "Consultando rondas...";
  if (meta) meta.textContent = "Cargando historial";
  setEmptyTableRow($("rondaTable"), "Cargando rondas...", 6);

  try {
    const rows = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      let query = sb
        .from("perimeter_rounds")
        .select("id,store_id,condition,observations,photo_paths,created_by_name,created_at")
        .in("store_id", stores.map((store) => store.id))
        .order("created_at", { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (fromDate) query = query.gte("created_at", new Date(`${fromDate}T00:00:00`).toISOString());
      if (toDate) query = query.lte("created_at", new Date(`${toDate}T23:59:59.999`).toISOString());
      const condition = $("rondaConditionFilter")?.value || "";
      if (condition) query = query.eq("condition", condition);
      const { data, error } = await query;
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < pageSize) break;
    }

    const visibleRows = rows.slice(0, 50);
    const photoPaths = [...new Set(visibleRows.flatMap((record) => record.photo_paths || []))];
    const signedUrls = new Map();
    if (photoPaths.length) {
      const { data, error } = await sb.storage
        .from(RONDA_STORAGE_BUCKET)
        .createSignedUrls(photoPaths, 3600);
      if (error) throw error;
      (data || []).forEach((item) => {
        if (item.path && item.signedUrl) signedUrls.set(item.path, item.signedUrl);
      });
    }

    state.rondaRows = rows;
    renderRondaRows(rows, signedUrls);
    if (meta) meta.textContent = `${rows.length.toLocaleString("es-VE")} rondas; se muestran hasta 50.`;
    status.textContent = rows.length
      ? `Se encontraron ${rows.length.toLocaleString("es-VE")} rondas.`
      : "No se encontraron rondas con esos filtros.";
    exportButton.disabled = rows.length === 0;
    exportButton.onclick = () => {
      const storeById = new Map(state.visibleStores.map((store) => [String(store.id), store.name]));
      downloadCsv(
        `rondas-perimetrales-${fromDate || "inicio"}-${toDate || "hoy"}.csv`,
        ["Fecha", "Tienda", "Registrado por", "Condición", "Observación", "Fotos"],
        rows.map((record) => [
          record.created_at,
          storeById.get(String(record.store_id)) || `Tienda ${record.store_id}`,
          record.created_by_name || "Usuario",
          record.condition === "con_novedad" ? "Con novedad" : "Sin novedad",
          record.observations || "",
          `${(record.photo_paths || []).length} foto(s)`,
        ])
      );
    };
  } catch (error) {
    console.error("Error consultando rondas perimetrales:", error);
    status.textContent = `No se pudo cargar el historial de rondas: ${error.message || error}`;
    if (meta) meta.textContent = "Consulta fallida";
    setEmptyTableRow($("rondaTable"), `Error: ${error.message || error}`, 6);
  } finally {
    if (applyButton) applyButton.disabled = false;
  }
}

function renderStoreOperationEventRows(rows) {
  const tbody = $("storeOperationHistoryTable");
  if (!tbody) return;
  tbody.replaceChildren();
  if (!rows.length) {
    setEmptyTableRow(tbody, "No hay avisos para los filtros seleccionados.", 6);
    return;
  }

  const regionById = new Map(state.regions.map((region) => [String(region.id), region.name]));
  rows.slice(0, 50).forEach((record) => {
    const store = state.visibleStores.find((item) => String(item.id) === String(record.store_id));
    const row = document.createElement("tr");
    [
      formatCashDate(record.created_at),
      record.store_name || store?.name || `Tienda ${record.store_id}`,
      store ? regionById.get(String(store.region_id)) || "—" : "—",
      storeOperationEventLabel(record.event_type),
      record.created_by_name || "Usuario",
      record.observation || "—",
    ].forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    });
    tbody.append(row);
  });
}

async function loadStoreOperationEvents() {
  if (!hasAnyRole(["admin", "cecom", "coordinator"])) return;
  const status = $("storeOperationHistoryStatus");
  const meta = $("storeOperationHistoryMeta");
  const applyButton = $("storeOperationApply");
  const exportButton = $("storeOperationExport");
  if (!status || !exportButton) return;
  state.operationEventRows = [];
  exportButton.disabled = true;
  const fromDate = $("storeOperationDateFrom")?.value || "";
  const toDate = $("storeOperationDateTo")?.value || "";
  if (fromDate && toDate && fromDate > toDate) {
    status.textContent = "La fecha “Desde” no puede ser posterior a “Hasta”.";
    if (meta) meta.textContent = "Rango de fechas inválido";
    setEmptyTableRow($("storeOperationHistoryTable"), "Corrige el rango de fechas.", 6);
    return;
  }

  const stores = filteredStores("storeOperationRegion", "storeOperationStoreFilter");
  if (!stores.length) {
    status.textContent = "No hay tiendas dentro del alcance seleccionado.";
    if (meta) meta.textContent = "0 avisos";
    setEmptyTableRow($("storeOperationHistoryTable"), "No hay tiendas en este filtro.", 6);
    return;
  }

  if (applyButton) applyButton.disabled = true;
  status.textContent = "Consultando avisos...";
  setEmptyTableRow($("storeOperationHistoryTable"), "Cargando avisos...", 6);
  try {
    const rows = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      let query = sb
        .from("store_operation_events")
        .select("id,store_id,store_name,event_type,observation,created_by_name,is_restoration,created_at")
        .in("store_id", stores.map((store) => store.id))
        .order("created_at", { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (fromDate) query = query.gte("created_at", new Date(`${fromDate}T00:00:00`).toISOString());
      if (toDate) query = query.lte("created_at", new Date(`${toDate}T23:59:59.999`).toISOString());
      const eventType = $("storeOperationTypeFilter")?.value || "";
      if (eventType) query = query.eq("event_type", eventType);
      const { data, error } = await query;
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < pageSize) break;
    }
    state.operationEventRows = rows;
    renderStoreOperationEventRows(rows);
    if (meta) meta.textContent = `${rows.length.toLocaleString("es-VE")} avisos; se muestran hasta 50.`;
    status.textContent = rows.length
      ? `Se encontraron ${rows.length.toLocaleString("es-VE")} avisos.`
      : "No se encontraron avisos con esos filtros.";
    exportButton.disabled = rows.length === 0;
    exportButton.onclick = () => {
      const regionById = new Map(state.regions.map((region) => [String(region.id), region.name]));
      const storeById = new Map(state.visibleStores.map((store) => [String(store.id), store]));
      downloadCsv(
        `operacion-tiendas-${fromDate || "inicio"}-${toDate || "hoy"}.csv`,
        ["Fecha", "Tienda", "Región", "Evento", "Registrado por", "Observación"],
        rows.map((record) => {
          const store = storeById.get(String(record.store_id));
          return [
            record.created_at,
            record.store_name || store?.name || `Tienda ${record.store_id}`,
            store ? regionById.get(String(store.region_id)) || "" : "",
            storeOperationEventLabel(record.event_type),
            record.created_by_name || "Usuario",
            record.observation || "",
          ];
        })
      );
    };
  } catch (error) {
    console.error("Error consultando movimientos de tienda:", error);
    status.textContent = `No se pudieron cargar los avisos: ${error.message || error}`;
    if (meta) meta.textContent = "Consulta fallida";
    setEmptyTableRow($("storeOperationHistoryTable"), `Error: ${error.message || error}`, 6);
  } finally {
    if (applyButton) applyButton.disabled = false;
  }
}

async function loadStoreOperationNotifications(append = false) {
  if (!hasAnyRole(["admin", "cecom", "coordinator"])) return;
  const status = $("storeOperationNotificationsStatus");
  const meta = $("storeOperationNotificationsMeta");
  const tbody = $("storeOperationNotificationsTable");
  const markAllButton = $("storeOperationNotificationsMarkAll");
  if (!status || !tbody) return;

  const pageSize = 50;
  const offset = append ? state.operationNotifications.length : 0;
  if (!append) {
    state.operationNotifications = [];
    tbody.replaceChildren();
    setEmptyTableRow(tbody, "Consultando avisos...", 5);
  }
  status.textContent = "Consultando avisos pendientes...";
  try {
    const [countResult, rowsResult] = await Promise.all([
      sb
        .from("store_operation_notifications")
        .select("id", { count: "exact", head: true })
        .eq("recipient_profile_id", state.profile.id)
        .is("read_at", null),
      sb
        .from("store_operation_notifications")
        .select("id,created_at,event:store_operation_events(store_id,store_name,event_type,created_by_name,observation)")
        .eq("recipient_profile_id", state.profile.id)
        .is("read_at", null)
        .order("created_at", { ascending: false })
        .range(offset, offset + pageSize - 1),
    ]);
    if (countResult.error) throw countResult.error;
    if (rowsResult.error) throw rowsResult.error;

    const rows = rowsResult.data || [];
    state.operationNotifications = append
      ? [...state.operationNotifications, ...rows]
      : rows;
    const unreadCount = countResult.count || 0;
    rows.forEach((notification) => {
      const record = notification.event;
      const store = record
        ? state.visibleStores.find((item) => String(item.id) === String(record.store_id))
        : null;
      const row = document.createElement("tr");
      const values = [
        formatCashDate(notification.created_at),
        record?.store_name || store?.name || `Tienda ${record?.store_id || ""}`,
        record ? storeOperationEventLabel(record.event_type) : "Movimiento no disponible",
        record?.created_by_name || "Usuario",
      ];
      values.forEach((value) => {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(cell);
      });
      const actionCell = document.createElement("td");
      const readButton = document.createElement("button");
      readButton.className = "button button-soft";
      readButton.type = "button";
      readButton.dataset.readStoreOperationNotification = String(notification.id);
      readButton.textContent = "Marcar leído";
      actionCell.append(readButton);
      row.append(actionCell);
      tbody.append(row);
    });

    if (!state.operationNotifications.length) {
      setEmptyTableRow(tbody, "No tienes avisos pendientes.", 5);
    }
    if (meta) {
      const shown = state.operationNotifications.length;
      meta.textContent = `${unreadCount.toLocaleString("es-VE")} pendiente(s); mostrando ${shown.toLocaleString("es-VE")}.`;
    }
    status.textContent = unreadCount
      ? `Tienes ${unreadCount.toLocaleString("es-VE")} aviso(s) sin leer.`
      : "Todos los avisos están leídos.";
    if (markAllButton) markAllButton.disabled = unreadCount === 0;

    let loadMoreButton = $("storeOperationNotificationsLoadMore");
    if (!loadMoreButton) {
      loadMoreButton = document.createElement("button");
      loadMoreButton.id = "storeOperationNotificationsLoadMore";
      loadMoreButton.className = "button button-soft";
      loadMoreButton.type = "button";
      loadMoreButton.textContent = "Cargar más avisos";
      $("storeOperationNotificationsPanel")?.append(loadMoreButton);
      loadMoreButton.addEventListener("click", () => loadStoreOperationNotifications(true));
    }
    loadMoreButton.hidden = state.operationNotifications.length >= unreadCount;
  } catch (error) {
    console.error("Error cargando avisos pendientes:", error);
    status.textContent = `No se pudieron cargar los avisos: ${error.message || error}. Verifica que la migración de notificaciones esté aplicada.`;
    if (meta) meta.textContent = "Consulta fallida";
    if (markAllButton) markAllButton.disabled = true;
    setEmptyTableRow(tbody, `Error: ${error.message || error}`, 5);
  }
}

window.refreshRondasModule = loadRondasModule;
window.refreshStoreOperationEvents = loadStoreOperationEvents;

async function savePerimeterRound(event) {
  event.preventDefault();
  const form = $("rondaExternaForm");
  const submitButton = form?.querySelector('[type="submit"]');
  const storeId = Number($("rondaStore")?.value || 0);
  const store = state.visibleStores.find((item) => Number(item.id) === storeId);
  const files = Array.from($("rondaPhotos")?.files || []);
  if (!store) return showToast("Selecciona una tienda de tu alcance.");
  if (!files.length) return showToast("Adjunta al menos una foto de la ronda.");
  if (files.length > RONDA_MAX_PHOTOS) {
    return showToast(`Puedes adjuntar un máximo de ${RONDA_MAX_PHOTOS} fotos.`);
  }
  const invalidFile = files.find((file) =>
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > RONDA_MAX_PHOTO_BYTES
  );
  if (invalidFile) {
    return showToast("Usa fotos JPG, PNG o WEBP de hasta 10 MB cada una.");
  }
  if (files.reduce((total, file) => total + file.size, 0) > RONDA_MAX_TOTAL_BYTES) {
    return showToast("El conjunto de fotos no puede superar los 30 MB por ronda.");
  }
  if (!window.crypto?.randomUUID) {
    return showToast("Este navegador no permite generar nombres seguros para las fotos.");
  }

  if (submitButton) submitButton.disabled = true;
  const uploadedPaths = [];
  const removeUploadedPhotos = async () => {
    if (!uploadedPaths.length) return null;
    const { error } = await sb.storage.from(RONDA_STORAGE_BUCKET).remove(uploadedPaths);
    if (error) {
      console.error("No se pudieron retirar las fotos de una ronda que no se guardó:", error);
      return error;
    }
    uploadedPaths.length = 0;
    return null;
  };

  try {
    for (const file of files) {
      const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
      const path = `${storeId}/${window.crypto.randomUUID()}.${extension}`;
      const { error } = await sb.storage
        .from(RONDA_STORAGE_BUCKET)
        .upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw error;
      uploadedPaths.push(path);
    }

    const { error } = await sb.from("perimeter_rounds").insert({
      store_id: storeId,
      condition: $("rondaStatus")?.value || "sin_novedad",
      observations: $("rondaNotes")?.value.trim() || null,
      photo_paths: uploadedPaths,
    });
    if (error) {
      const cleanupError = await removeUploadedPhotos();
      throw cleanupError
        ? new Error(`${error.message}. No se pudieron limpiar algunas fotos temporales: ${cleanupError.message}`)
        : error;
    }

    showToast("Ronda guardada con tu nombre y evidencias.");
    form.reset();
    setCurrentUserStoreDefault("rondaStore");
    if ($("rondaActorName")) $("rondaActorName").value = getActorName();
    await loadRondasModule();
  } catch (error) {
    const cleanupError = await removeUploadedPhotos();
    const message = error?.message || String(error);
    $("rondaHistoryStatus").textContent = `No se pudo guardar la ronda: ${message}`;
    showToast(`Error guardando la ronda: ${message}`);
    if (cleanupError) {
      $("rondaHistoryStatus").textContent += ` También falló la limpieza de fotos temporales: ${cleanupError.message}`;
    }
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}

async function saveStoreOperationEvent(event) {
  event.preventDefault();
  const form = $("storeOperationEventForm");
  const submitButton = form?.querySelector('[type="submit"]');
  const storeId = Number($("storeOperationStore")?.value || 0);
  const store = state.visibleStores.find((item) => Number(item.id) === storeId);
  const status = $("storeOperationEventStatus");
  if (!store) {
    if (status) status.textContent = "Selecciona una tienda de tu alcance.";
    return;
  }
  if (submitButton) submitButton.disabled = true;
  if (status) status.textContent = "Guardando el evento...";
  try {
    const { error } = await sb.from("store_operation_events").insert({
      store_id: storeId,
      event_type: $("storeOperationType")?.value || "opening",
      observation: $("storeOperationObservation")?.value.trim() || null,
    });
    if (error) throw error;
    if (status) {
      status.textContent =
        "Evento guardado con tu nombre. Los administradores y coordinadores regionales conectados recibirán el aviso en tiempo real.";
    }
    showToast("Movimiento de tienda registrado.");
    form.reset();
    setCurrentUserStoreDefault("storeOperationStore");
    if ($("storeOperationActor")) $("storeOperationActor").value = getActorName();
    if (hasAnyRole(["admin", "cecom", "coordinator"])) {
      await loadStoreOperationEvents();
    }
  } catch (error) {
    console.error("Error guardando movimiento de tienda:", error);
    if (status) status.textContent = `No se pudo registrar el evento: ${error.message || error}`;
    showToast(`Error registrando movimiento de tienda: ${error.message || error}`);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}

async function loadOperationalArchives() {
  if (!isAdminRole()) return;
  const status = $("operationalArchivesStatus");
  const tbody = $("operationalArchivesTable");
  if (!status || !tbody) return;

  status.textContent = "Consultando copias archivadas...";
  tbody.replaceChildren();
  try {
    const result = await callManageUsers({ action: "list_operational_archives" });
    const archives = Array.isArray(result.archives) ? result.archives : [];
    if (!archives.length) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 12;
      td.textContent = "No hay copias archivadas.";
      tr.append(td);
      tbody.append(tr);
      status.textContent = "Las limpiezas confirmadas aparecerán aquí para poder restaurarlas.";
      return;
    }

    archives.forEach((archive) => {
      const tr = document.createElement("tr");
      const profile = state.profiles.find(
        (item) => String(item.id) === String(archive.archived_by)
      );
      const timestamp = archive.archived_at
        ? new Date(archive.archived_at).toLocaleString("es-VE")
        : "";
      const cells = [
        timestamp,
        profile?.full_name || profile?.username || String(archive.archived_by || ""),
        archive.total,
        archive.form_submissions,
        archive.fuel_reports,
        archive.cash_arqueos,
        archive.cash_valijas,
        archive.alert_triggers,
        archive.perimeter_rounds,
        archive.store_operation_events,
        archive.restored ? "Restaurado" : "Disponible",
      ];
      cells.forEach((value) => {
        const td = document.createElement("td");
        td.textContent = String(value ?? 0);
        tr.append(td);
      });

      const actionCell = document.createElement("td");
      const actions = document.createElement("div");
      actions.className = "archive-actions";
      const verifyButton = document.createElement("button");
      verifyButton.className = "button button-soft";
      verifyButton.type = "button";
      verifyButton.dataset.verifyOperationalArchive = String(archive.batch_id);
      verifyButton.textContent = "Verificar";
      verifyButton.disabled = Boolean(archive.restored);
      actions.append(verifyButton);
      const restoreButton = document.createElement("button");
      restoreButton.className = "button button-soft";
      restoreButton.type = "button";
      restoreButton.dataset.restoreOperationalArchive = String(archive.batch_id);
      restoreButton.textContent = archive.restored ? "Ya restaurado" : "Restaurar";
      restoreButton.disabled = Boolean(archive.restored);
      actions.append(restoreButton);
      actionCell.append(actions);
      tr.append(actionCell);
      tbody.append(tr);
    });
    status.textContent = `${archives.length.toLocaleString("es-VE")} copia(s) archivada(s).`;
  } catch (error) {
    console.error("Error consultando copias archivadas:", error);
    status.textContent = `No se pudieron cargar las copias: ${error.message || error}`;
  }
}

function formatCashAmount(value, currency) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "Pendiente";
  return `${currency} ${new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)}`;
}

function formatCashDifference(value, currency) {
  const amount = Number(value || 0);
  const sign = amount > 0 ? "+" : amount < 0 ? "−" : "";
  return `${currency} ${sign}${new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(amount))}`;
}

function getCashActorName(userId) {
  if (!userId) return "—";
  if (String(userId) === String(state.profile?.id)) return getActorName();
  const profile = state.profiles.find((item) => String(item.id) === String(userId));
  return profile?.full_name || profile?.username || String(userId).slice(0, 8);
}

function formatCashDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("es-VE");
}

function storeOperationEventLabel(eventType) {
  return {
    pre_opening: "Preapertura",
    opening: "Apertura",
    closing: "Cierre",
  }[eventType] || "Evento";
}

function cashStatusLabel(status) {
  return {
    pending_visual: "Pendiente visual",
    reconciled: "Conciliado",
    with_difference: "Con diferencia",
    in_transit: "En tránsito",
    delivered: "Entregada conforme",
  }[status] || status || "—";
}

function arqueoStatusLabel(record) {
  if (["Cuadre exacto", "Sobrante", "Faltante"].includes(record.result_status)) return record.result_status;
  if (record.status !== "with_difference") return cashStatusLabel(record.status);
  const usdDifference = Math.round((Number(record.visual_usd || 0) - Number(record.received_usd || 0)) * 100) / 100;
  const bsDifference = Math.round((Number(record.visual_bs || 0) - Number(record.received_bs || 0)) * 100) / 100;
  if (usdDifference === 0 && bsDifference === 0) return "Cuadre exacto";
  return usdDifference < 0 || bsDifference < 0 ? "Faltante" : "Sobrante";
}

async function fetchCashRows(table, columns, storeIds, orderColumn, status = "", limit = 0) {
  const pageSize = 1000;
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const end = limit ? Math.min(offset + pageSize, limit) - 1 : offset + pageSize - 1;
    let query = sb
      .from(table)
      .select(columns)
      .in("store_id", storeIds)
      .order(orderColumn, { ascending: false })
      .range(offset, end);
    if (status) query = query.eq("status", status);

    const { data, error } = await query;
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < end - offset + 1 || (limit && rows.length >= limit)) break;
  }
  return rows;
}

async function refreshDashboardCashOperations(stores) {
  const tableBody = $("cashOpsDashboardTable");
  const summaryMeta = $("cashOpsSummaryMeta");
  const storeIds = stores.map((store) => Number(store.id));
  const setMetric = (id, value) => {
    const element = $(id);
    if (element) element.textContent = value;
  };
  const regionNameById = new Map((state.regions || []).map((region) => [
    String(region.id),
    region.name,
  ]));
  const storeCounts = new Map(storeIds.map((id) => [
    id,
    { arqPending: 0, valijaTransit: 0, arqDifferences: 0, valijaDifferences: 0 },
  ]));

  const renderError = (error) => {
    const message = error?.message || String(error);
    setMetric("dashCashArqPending", "—");
    setMetric("dashCashValijaTransit", "—");
    if (summaryMeta) summaryMeta.textContent = `No se pudo cargar el resumen: ${message}`;
    if (tableBody) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 7;
      cell.textContent = `Error al cargar arqueos y valijas: ${message}`;
      row.append(cell);
      tableBody.replaceChildren(row);
    }
    console.error("Error cargando el resumen de arqueos y valijas", error);
  };

  if (!storeIds.length) {
    setMetric("dashCashArqPending", "0");
    setMetric("dashCashValijaTransit", "0");
    if (summaryMeta) summaryMeta.textContent = "No hay tiendas disponibles con los filtros seleccionados.";
    if (tableBody) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 7;
      cell.textContent = "No hay tiendas en este filtro.";
      row.append(cell);
      tableBody.replaceChildren(row);
    }
    return;
  }

  try {
    const [pendingArqueos, transitValijas, arqueoDifferences, valijaDifferences] = await Promise.all([
      fetchCashRows("cash_arqueos", "store_id", storeIds, "created_at", "pending_visual"),
      fetchCashRows("cash_valijas", "store_id", storeIds, "created_at", "in_transit"),
      fetchCashRows("cash_arqueos", "store_id", storeIds, "created_at", "with_difference"),
      fetchCashRows("cash_valijas", "store_id", storeIds, "created_at", "with_difference"),
    ]);
    const addCounts = (rows, key) => rows.forEach((row) => {
      const counts = storeCounts.get(Number(row.store_id));
      if (counts) counts[key] += 1;
    });
    addCounts(pendingArqueos, "arqPending");
    addCounts(transitValijas, "valijaTransit");
    addCounts(arqueoDifferences, "arqDifferences");
    addCounts(valijaDifferences, "valijaDifferences");

    const total = (key) => Array.from(storeCounts.values()).reduce((sum, counts) => sum + counts[key], 0);
    setMetric("dashCashArqPending", formatNum(total("arqPending")));
    setMetric("dashCashValijaTransit", formatNum(total("valijaTransit")));
    if (summaryMeta) summaryMeta.textContent = "Pendientes actuales y diferencias registradas, sin límite de fecha; se aplican los filtros de región y tienda.";

    if (tableBody) {
      tableBody.replaceChildren();
      stores.forEach((store) => {
        const counts = storeCounts.get(Number(store.id));
        const differenceCount = counts.arqDifferences + counts.valijaDifferences;
        const row = document.createElement("tr");
        const cells = [
          store.name,
          regionNameById.get(String(store.region_id)) || "—",
          formatNum(counts.arqPending),
          formatNum(counts.valijaTransit),
          formatNum(counts.arqDifferences),
          formatNum(counts.valijaDifferences),
          differenceCount
            ? "Con diferencia"
            : counts.arqPending
              ? "Pendiente"
              : counts.valijaTransit
                ? "En tránsito"
                : "Al día",
        ];
        cells.forEach((value, index) => {
          const cell = document.createElement("td");
          cell.textContent = value;
          if (index === 0) {
            const name = document.createElement("strong");
            name.textContent = value;
            cell.replaceChildren(name);
          }
          row.append(cell);
        });
        tableBody.append(row);
      });
      if (!stores.length) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 7;
        cell.textContent = "No hay tiendas en este filtro.";
        row.append(cell);
        tableBody.append(row);
      }
    }
  } catch (error) {
    renderError(error);
  }
}

function fillPendingCashSelect(selectId, records, labelForRecord, prompt) {
  const select = $(selectId);
  if (!select) return;
  const previousId = select.value;
  select.replaceChildren(new Option(prompt, ""));
  records.forEach((record) => {
    select.add(new Option(labelForRecord(record), String(record.id)));
  });
  if (records.some((record) => String(record.id) === previousId)) {
    select.value = previousId;
  }
}

function renderCashHistory(tableId, rows, columns, emptyMessage) {
  const tbody = $(tableId);
  if (!tbody) return;
  tbody.replaceChildren();
  if (!rows.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = columns.length;
    cell.textContent = emptyMessage;
    row.append(cell);
    tbody.append(row);
    return;
  }

  rows.forEach((record) => {
    const row = document.createElement("tr");
    columns.forEach((getValue) => {
      const cell = document.createElement("td");
      cell.textContent = String(getValue(record) ?? "—");
      row.append(cell);
    });
    tbody.append(row);
  });
}

function updateArqueoVisualSummary() {
  const select = $("arqPendingSelect");
  const record = state.arqueos.find(
    (item) => String(item.id) === String(select?.value || "")
  );
  const summary = $("arqSelectedSummary");
  const preview = $("arqDiffPreview");
  if (!record) {
    if (summary) summary.textContent = "Selecciona un arqueo pendiente para ver el monto recibido.";
    if (preview) preview.textContent = "";
    return;
  }

  if (summary) {
    const store = state.visibleStores.find((item) => String(item.id) === String(record.store_id));
    summary.textContent =
      `${store?.name || "Tienda"} · ${record.arqueo_number} · ` +
      `Recibido: ${formatCashAmount(record.received_usd, "$")} / ${formatCashAmount(record.received_bs, "Bs")}`;
  }
  const visualUsd = Number($("arqCloseUsd")?.value);
  const visualBs = Number($("arqCloseBs")?.value);
  const diffUsd = Math.round((visualUsd - Number(record.received_usd)) * 100) / 100;
  const diffBs = Math.round((visualBs - Number(record.received_bs)) * 100) / 100;
  const rate = Number(state.bcvRate || record.received_exchange_rate || 0);
  const receivedTotalUsd = Number(record.received_usd || 0) +
    Number(record.received_usd_calculated ?? (rate > 0 ? Number(record.received_bs || 0) / rate : 0));
  const visualTotalUsd = visualUsd +
    (rate > 0 ? Number((visualBs / rate).toFixed(2)) : 0);
  const totalDifference = rate > 0
    ? Math.round((visualTotalUsd - receivedTotalUsd) * 100) / 100
    : diffUsd;
  const currencyDifferenceWithoutRate = rate <= 0 && diffBs !== 0;
  const hasDifference = Math.abs(totalDifference) >= 0.01 || currencyDifferenceWithoutRate;
  const differenceStatus = !hasDifference && !currencyDifferenceWithoutRate
    ? "Cuadre exacto"
    : totalDifference < 0 || diffBs < 0 ? "Faltante" : "Sobrante";
  if ($("arqResultStatus")) {
    $("arqResultStatus").value = differenceStatus;
    $("arqResultStatus").dataset.calculatedStatus = differenceStatus;
  }
  if (preview) {
    preview.textContent =
      `Diferencia: ${formatCashDifference(diffUsd, "$")} / ${formatCashDifference(diffBs, "Bs")}` +
      (rate > 0
        ? ` · Total equivalente: ${formatCashDifference(totalDifference, "$")}`
        : " · Falta una tasa BCV para comparar el total") +
      (hasDifference ? ` · Estatus: ${differenceStatus}.` : " · Los montos coinciden.");
    preview.style.color = hasDifference ? "#b42318" : "#176b66";
  }
}

function updateValijaDeliverySummary() {
  const select = $("valPendingSelect");
  const record = state.valijas.find(
    (item) => String(item.id) === String(select?.value || "")
  );
  const summary = $("valSelectedSummary");
  const preview = $("valDiffPreview");
  if (!record) {
    if (summary) summary.textContent = "Selecciona una valija pendiente para ver el monto retirado.";
    if (preview) preview.textContent = "";
    return;
  }

  if (summary) {
    const store = state.visibleStores.find((item) => String(item.id) === String(record.store_id));
    summary.textContent =
      `${store?.name || "Tienda"} · Precinto ${record.seal_number} · ` +
      `Retirado: ${formatCashAmount(record.retired_usd, "$")} / ${formatCashAmount(record.retired_bs, "Bs")}`;
  }
  const deliveredUsd = Number($("valEntregaUsd")?.value);
  const deliveredBs = Number($("valEntregaBs")?.value);
  const diffUsd = Math.round((deliveredUsd - Number(record.retired_usd)) * 100) / 100;
  const diffBs = Math.round((deliveredBs - Number(record.retired_bs)) * 100) / 100;
  const hasDifference = diffUsd !== 0 || diffBs !== 0;
  if (preview) {
    preview.textContent =
      `Diferencia: ${formatCashDifference(diffUsd, "$")} / ${formatCashDifference(diffBs, "Bs")}` +
      (hasDifference ? " · Se guardará como CON DIFERENCIA." : " · Los montos coinciden.");
    preview.style.color = hasDifference ? "#b42318" : "#176b66";
  }
}

function updateArqueoUsdPreviews() {
  const rate = Number(state.bcvRate || 0);
  const receivedBs = Number($("arqInitBs")?.value || 0);
  const visualBs = Number($("arqCloseBs")?.value || 0);
  const receivedUsd = rate > 0 ? Math.round((receivedBs / rate) * 100) / 100 : null;
  const visualUsd = rate > 0 ? Math.round((visualBs / rate) * 100) / 100 : null;
  if ($("arqReceivedUsdPreview")) {
    $("arqReceivedUsdPreview").textContent = receivedUsd === null
      ? "Equivalente: ingresa o espera la tasa BCV"
      : `Equivalente: $${receivedUsd.toFixed(2)} USD`;
  }
  if ($("arqVisualUsdPreview")) {
    $("arqVisualUsdPreview").textContent = visualUsd === null
      ? "Equivalente: ingresa o espera la tasa BCV"
      : `Equivalente: $${visualUsd.toFixed(2)} USD`;
  }
  updateArqueoVisualSummary();
}

window.refreshArqueosModule = async () => {
  const storeIds = state.visibleStores.map((store) => store.id);
  if (!storeIds.length) {
    state.arqueos = [];
    fillPendingCashSelect("arqPendingSelect", [], () => "", "No hay arqueos pendientes.");
    renderCashHistory("arqueosHistoryTable", [], Array(7).fill(() => ""), "No hay tiendas en tu alcance.");
    if ($("arqueoPendingCount")) $("arqueoPendingCount").textContent = "0";
    if ($("arqueoReconciledCount")) $("arqueoReconciledCount").textContent = "0";
    if ($("arqueoDifferenceCount")) $("arqueoDifferenceCount").textContent = "0";
    updateArqueoVisualSummary();
    return;
  }

  try {
    let fields =
      "id, store_id, arqueo_number, invoice_number, payment_reference, received_usd, received_bs, result_status, " +
      "received_exchange_rate, visual_exchange_rate, received_usd_calculated, visual_usd_calculated, " +
      "opening_observation, visual_usd, visual_bs, visual_observation, received_by, " +
      "received_by_name, visual_by, visual_by_name, status, created_at, visual_at";
    let [pending, history] = await Promise.all([
      fetchCashRows("cash_arqueos", fields, storeIds, "created_at", "pending_visual"),
      fetchCashRows("cash_arqueos", fields, storeIds, "created_at", "", 30),
    ]);
    state.arqueos = Array.from(
      new Map([...pending, ...history].map((record) => [String(record.id), record])).values()
    );
    if ($("arqueoPendingCount")) $("arqueoPendingCount").textContent = formatNum(pending.length);
    if ($("arqueoReconciledCount")) {
      $("arqueoReconciledCount").textContent = formatNum(
        history.filter((record) => record.status === "reconciled").length
      );
    }
    if ($("arqueoDifferenceCount")) {
      $("arqueoDifferenceCount").textContent = formatNum(
        history.filter((record) => record.status === "with_difference").length
      );
    }

    fillPendingCashSelect(
      "arqPendingSelect",
      pending,
      (record) => {
        const store = state.visibleStores.find((item) => String(item.id) === String(record.store_id));
        return `${store?.name || "Tienda"} · ${record.arqueo_number} · ${formatCashAmount(record.received_usd, "$")}`;
      },
      pending.length ? "Selecciona un arqueo pendiente..." : "No hay arqueos pendientes."
    );

    const storeMap = new Map(state.visibleStores.map((store) => [String(store.id), store.name]));
    renderCashHistory(
      "arqueosHistoryTable",
      history,
      [
        (record) => record.arqueo_number,
        (record) => record.invoice_number || "—",
        (record) => storeMap.get(String(record.store_id)) || "—",
        (record) => `${formatCashAmount(record.received_usd, "$")} / ${formatCashAmount(record.received_bs, "Bs")}`,
        (record) => record.visual_usd == null
          ? "Pendiente"
          : `${formatCashAmount(record.visual_usd, "$")} / ${formatCashAmount(record.visual_bs, "Bs")}`,
        (record) =>
          record.visual_by_name ||
          record.received_by_name ||
          getCashActorName(record.visual_by || record.received_by),
        (record) => arqueoStatusLabel(record),
      ],
      "Sin arqueos registrados."
    );
    updateArqueoVisualSummary();
  } catch (error) {
    console.error("Error cargando arqueos:", error);
    if (/invoice_number|column/i.test(error.message || "")) {
      try {
        const baseFields =
          "id, store_id, arqueo_number, payment_reference, received_usd, received_bs, " +
          "opening_observation, visual_usd, visual_bs, visual_observation, received_by, " +
          "received_by_name, visual_by, visual_by_name, status, created_at, visual_at";
        const [pending, history] = await Promise.all([
          fetchCashRows("cash_arqueos", baseFields, storeIds, "created_at", "pending_visual"),
          fetchCashRows("cash_arqueos", baseFields, storeIds, "created_at", "", 30),
        ]);
        state.arqueos = Array.from(
          new Map([...pending, ...history].map((record) => [String(record.id), record])).values()
        );
        if ($("arqueoPendingCount")) $("arqueoPendingCount").textContent = formatNum(pending.length);
        fillPendingCashSelect(
          "arqPendingSelect",
          pending,
          (record) => {
            const store = state.visibleStores.find((item) => String(item.id) === String(record.store_id));
            return `${store?.name || "Tienda"} · ${record.arqueo_number} · ${formatCashAmount(record.received_usd, "$")}`;
          },
          pending.length ? "Selecciona un arqueo pendiente..." : "No hay arqueos pendientes."
        );
        const storeMap = new Map(state.visibleStores.map((store) => [String(store.id), store.name]));
        renderCashHistory(
          "arqueosHistoryTable",
          history,
          [
            (record) => record.arqueo_number,
            () => "—",
            (record) => storeMap.get(String(record.store_id)) || "—",
            (record) => `${formatCashAmount(record.received_usd, "$")} / ${formatCashAmount(record.received_bs, "Bs")}`,
            (record) => record.visual_usd == null
              ? "Pendiente"
              : `${formatCashAmount(record.visual_usd, "$")} / ${formatCashAmount(record.visual_bs, "Bs")}`,
            (record) => record.visual_by_name || record.received_by_name || getCashActorName(record.visual_by || record.received_by),
            (record) => arqueoStatusLabel(record),
          ],
          "Sin arqueos registrados."
        );
        updateArqueoVisualSummary();
        showToast("Arqueos cargados. Ejecuta la migración piloto para habilitar Número de factura.");
        return;
      } catch (retryError) {
        console.error("Error cargando arqueos sin invoice_number:", retryError);
      }
    }
    ["arqueoPendingCount", "arqueoReconciledCount", "arqueoDifferenceCount"].forEach((id) => {
      if ($(id)) $(id).textContent = "—";
    });
    showToast("Error cargando arqueos: " + error.message);
  }
};

window.refreshValijasModule = async () => {
  const storeIds = state.visibleStores.map((store) => store.id);
  if (!storeIds.length) {
    state.valijas = [];
    fillPendingCashSelect("valPendingSelect", [], () => "", "No hay valijas en tránsito.");
    renderCashHistory("valijasHistoryTable", [], Array(6).fill(() => ""), "No hay tiendas en tu alcance.");
    if ($("valijaTransitCount")) $("valijaTransitCount").textContent = "0";
    if ($("valijaDeliveredCount")) $("valijaDeliveredCount").textContent = "0";
    if ($("valijaDifferenceCount")) $("valijaDifferenceCount").textContent = "0";
    updateValijaDeliverySummary();
    return;
  }

  try {
    const fields =
      "id, store_id, seal_number, supervisor_name, retired_usd, retired_bs, " +
      "withdrawal_observation, delivered_usd, delivered_bs, delivery_observation, " +
      "retired_by, retired_by_name, delivered_by, delivered_by_name, status, created_at, delivered_at";
    const [pending, history] = await Promise.all([
      fetchCashRows("cash_valijas", fields, storeIds, "created_at", "in_transit"),
      fetchCashRows("cash_valijas", fields, storeIds, "created_at", "", 30),
    ]);
    state.valijas = Array.from(
      new Map([...pending, ...history].map((record) => [String(record.id), record])).values()
    );
    if ($("valijaTransitCount")) $("valijaTransitCount").textContent = formatNum(pending.length);
    if ($("valijaDeliveredCount")) {
      $("valijaDeliveredCount").textContent = formatNum(
        history.filter((record) => record.status === "delivered").length
      );
    }
    if ($("valijaDifferenceCount")) {
      $("valijaDifferenceCount").textContent = formatNum(
        history.filter((record) => record.status === "with_difference").length
      );
    }

    fillPendingCashSelect(
      "valPendingSelect",
      pending,
      (record) => {
        const store = state.visibleStores.find((item) => String(item.id) === String(record.store_id));
        return `${store?.name || "Tienda"} · ${record.seal_number} · ${formatCashAmount(record.retired_usd, "$")}`;
      },
      pending.length ? "Selecciona una valija en tránsito..." : "No hay valijas en tránsito."
    );

    const storeMap = new Map(state.visibleStores.map((store) => [String(store.id), store.name]));
    renderCashHistory(
      "valijasHistoryTable",
      history,
      [
        (record) => record.seal_number,
        (record) => storeMap.get(String(record.store_id)) || "—",
        (record) => `${formatCashAmount(record.retired_usd, "$")} / ${formatCashAmount(record.retired_bs, "Bs")}`,
        (record) => record.delivered_usd == null
          ? "Pendiente"
          : `${formatCashAmount(record.delivered_usd, "$")} / ${formatCashAmount(record.delivered_bs, "Bs")}`,
        (record) =>
          `${record.supervisor_name} · ${
            record.delivered_by_name ||
            record.retired_by_name ||
            getCashActorName(record.delivered_by || record.retired_by)
          }`,
        (record) => cashStatusLabel(record.status),
      ],
      "Sin valijas registradas."
    );
    updateValijaDeliverySummary();
  } catch (error) {
    console.error("Error cargando valijas:", error);
    ["valijaTransitCount", "valijaDeliveredCount", "valijaDifferenceCount"].forEach((id) => {
      if ($(id)) $(id).textContent = "—";
    });
    showToast("Error cargando valijas: " + error.message);
  }
};

function populateSelects() {
  const isNational = hasAnyRole(["admin", "cecom"]);
  const fixedRegionId =
    state.profile?.region_id ??
    state.visibleStores[0]?.region_id ??
    "";
  const availableRegions = isNational
    ? state.regions
    : state.regions.filter((region) => String(region.id) === String(fixedRegionId));
  const regionOptions =
    `<option value="">Todas</option>` +
    availableRegions.map((r) => `<option value="${r.id}">${r.name}</option>`).join("");

  [
    "dashboardRegion",
    "regionFilter",
    "scheduleRegionFilter",
    "newRegion",
    "receptionRegionFilter",
  ].forEach((id) => {
    const el = $(id);
    if (el) {
      el.innerHTML = regionOptions;
      if (!isNational && fixedRegionId) {
        el.value = String(fixedRegionId);
        el.disabled = true;
      } else {
        el.disabled = false;
      }
    }
  });

  const storeOptionsReq =
    `<option value="">${state.visibleStores.length ? "Selecciona una tienda..." : "No hay tiendas visibles (revisa RLS o catálogo)"}</option>` +
    state.visibleStores.map((s) => `<option value="${s.id}">${s.name}</option>`).join("");

  populateStoreFilter("dashboardStore", "dashboardRegion");
  populateStoreFilter("storeFilter", "regionFilter");
  populateStoreFilter("scheduleStoreFilter", "scheduleRegionFilter");
  populateScopedStoreFilters("receptionRegionFilter", "receptionStoreFilter");

  [
    "fuelStore",
    "staffStoreSelect",
    "cfStore",
    "newStore",
    "storeOperationStore",
    "receptionEntryStore",
    "adhocVisitStore",
  ].forEach((id) => {
    const el = $(id);
    if (el) el.innerHTML = storeOptionsReq;
  });
  ["arqStore", "valStore", "rondaStore"].forEach((id) => {
    const el = $(id);
    if (el) el.innerHTML = storeOptionsReq;
  });
  setCurrentUserStoreDefault("receptionEntryStore");
  const receptionStore = $("receptionEntryStore");
  if (receptionStore) {
    receptionStore.disabled = state.profile?.role === "inspector";
  }
  const storeEditSelect = $("storeEditSelect");
  if (storeEditSelect) {
    storeEditSelect.innerHTML = state.visibleStores
      .map((store) => `<option value="${store.id}">${store.name}</option>`)
      .join("");
  }

  const storeRegion = $("storeEditRegion");
  if (storeRegion) {
    storeRegion.innerHTML = state.regions
      .map((region) => `<option value="${region.id}">${region.name}</option>`)
      .join("");
  }

  const newRole = $("newRole");
  if (newRole) {
    let roles = [];
    if (isAdminRole()) {
      roles = [
        "cecom",
        "coordinator",
        "supervisor",
        "operator",
        "inspector",
      ];
      if (state.profile.role === "super_admin") roles.unshift("admin");
    }
    else if (state.profile.role === "coordinator") roles = ["supervisor", "operator", "inspector"];
    else if (state.profile.role === "supervisor") roles = ["inspector"];
    newRole.innerHTML = roles.map((r) => `<option value="${r}">${ROLE_LABELS[r]}</option>`).join("");
    updateNewUserLocationFields();
  }
  const editRole = $("editUserRole");
  if (editRole) {
    const roles = [
      "cecom", "cecom_operator", "coordinator", "supervisor", "operator", "inspector",
      "gerente", "gerente_nacional", "manager", "national_manager",
    ];
    if (state.profile.role === "super_admin") roles.unshift("admin");
    editRole.innerHTML = roles
      .map((role) => `<option value="${role}">${ROLE_LABELS[role]}</option>`)
      .join("");
  }

  updateFuelCapacityDisplay();
  populateStoreEditor();
}

function populateStoreEditor() {
  const select = $("storeEditSelect");
  const regionSelect = $("storeEditRegion");
  if (!select || !regionSelect || !isAdminRole()) return;

  const store = state.visibleStores.find(
    (item) => String(item.id) === String(select.value)
  ) || state.visibleStores[0];
  if (!store) {
    $("storeEditName").value = "";
    $("storeEditInternal").value = "";
    $("storeEditExternal").value = "";
    return;
  }

  select.value = String(store.id);
  $("storeEditName").value = store.name || "";
  regionSelect.value = String(store.region_id || "");
  $("storeEditInternal").value = Number(store.internal_tank_l || 0);
  $("storeEditExternal").value = Number(store.external_tank_l || 0);
}

function updateNewUserLocationFields() {
  const role = $("newRole")?.value;
  const regionField = $("newRegionField");
  const storeField = $("newStoreField");
  const regionSelect = $("newRegion");
  const storeSelect = $("newStore");
  if (!regionField || !storeField || !regionSelect || !storeSelect) return;

  const needsRegion = ["coordinator", "supervisor", "operator", "inspector", "cecom_operator"].includes(role);
  const needsStore = ["supervisor", "operator", "inspector", "cecom_operator"].includes(role);
  regionField.style.display = needsRegion ? "" : "none";
  storeField.style.display = needsStore ? "" : "none";
  regionSelect.required = needsRegion;
  storeSelect.required = needsStore;
  if (needsStore) {
    const stores = getAssignableStoresForRole(role, regionSelect.value);
    storeSelect.replaceChildren(
      ...stores.map((store) => new Option(store.name, String(store.id)))
    );
    if (!stores.some((store) => String(store.id) === storeSelect.value)) {
      storeSelect.value = stores[0] ? String(stores[0].id) : "";
    }
  }
}

function setEditUserLocationOptions(user = null) {
  const role = $("editUserRole")?.value;
  const regionField = $("editUserRegionField");
  const storeField = $("editUserStoreField");
  const regionSelect = $("editUserRegion");
  const storeSelect = $("editUserStore");
  if (!regionField || !storeField || !regionSelect || !storeSelect) return;

  const previousRegionId = regionSelect.value;
  const previousStoreId = storeSelect.value;
  const needsRegion = ["coordinator", "supervisor", "operator", "inspector", "cecom_operator"].includes(role);
  const needsStore = ["supervisor", "operator", "inspector", "cecom_operator"].includes(role);
  regionField.style.display = needsRegion ? "" : "none";
  storeField.style.display = needsStore ? "" : "none";

  const regionOptions = state.regions
    .map((region) => `<option value="${region.id}">${region.name}</option>`)
    .join("");
  regionSelect.innerHTML = regionOptions;
  const selectedRegionId = user?.region_id ?? previousRegionId;
  if (selectedRegionId) regionSelect.value = String(selectedRegionId);

  const stores = getAssignableStoresForRole(role, regionSelect.value);
  storeSelect.innerHTML = stores
    .map((store) => `<option value="${store.id}">${store.name}</option>`)
    .join("");
  const selectedStoreId = user?.store_id ?? previousStoreId;
  if (selectedStoreId) storeSelect.value = String(selectedStoreId);
}

function populateEditUserForm(userId = "") {
  const select = $("editUserSelect");
  if (!select || !isAdminRole()) return;

  const user = state.profiles.find((profile) => profile.id === (userId || select.value));
  if (!user) return;

  select.value = user.id;
  $("editUserFullName").value = user.full_name || "";
  $("editUserPhoneNumber").value = user.phone_number || "";
  $("editUserColor").value = user.ui_color || "";
  $("editUserRole").value = user.role;
  $("editUserActive").value = String(Boolean(user.active));
  setEditUserLocationOptions(user);
}

/* === MÓDULO HORARIOS (CARGOS, TURNOS APERTURA/CIERRE/INTERMEDIO, PERSONAL) === */
function getFilteredScheduleStores() {
  const regionVal = $("scheduleRegionFilter")?.value || "";
  const storeVal = $("scheduleStoreFilter")?.value || "";
  return state.visibleStores.filter((s) => {
    if (regionVal && String(s.region_id) !== String(regionVal)) return false;
    if (storeVal && String(s.id) !== String(storeVal)) return false;
    return true;
  });
}

function getAvailablePositions() {
  const byName = new Map();
  for (const p of state.schedulePositions || []) {
    byName.set(p.name.trim().toLowerCase(), p);
  }
  DEFAULT_POSITIONS.forEach((name, idx) => {
    const key = name.toLowerCase();
    if (!byName.has(key)) {
      byName.set(key, { id: `def-${idx + 1}`, name });
    }
  });
  return Array.from(byName.values());
}

function getAvailableShifts() {
  const byName = new Map();
  for (const sh of state.scheduleShifts || []) {
    byName.set(sh.name.trim().toLowerCase(), sh);
  }
  DEFAULT_SHIFT_NAMES.forEach((name, idx) => {
    const key = name.toLowerCase();
    if (!byName.has(key)) {
      byName.set(key, { id: `def-shift-${idx + 1}`, name });
    }
  });
  return Array.from(byName.values());
}

function populateScheduleDropdowns() {
  const positions = getAvailablePositions();

  const posSelect = $("staffPositionSelect");
  if (posSelect) {
    posSelect.innerHTML = positions
      .map((p) => `<option value="${p.id}">${p.name}</option>`)
      .join("");
  }

}

function renderScheduleTable() {
  const tbody = $("scheduleTable");
  if (!tbody) return;
  const editable = canEditSchedule();
  const filteredStores = getFilteredScheduleStores();
  const visibleStoreIds = new Set(filteredStores.map((s) => Number(s.id)));
  const storeMap = new Map(state.stores.map((s) => [Number(s.id), s.name]));
  const posMap = new Map(getAvailablePositions().map((p) => [String(p.id), p.name]));
  const staffRows = state.scheduleStaff.filter((st) => visibleStoreIds.has(Number(st.store_id)));
  if (!staffRows.length) {
    tbody.innerHTML = '<tr><td colspan="4">Sin personal registrado en este alcance. Agrega una persona arriba.</td></tr>';
  } else {
    tbody.innerHTML = staffRows.map((person) => `
      <tr>
        <td><strong>${escapeReceptionHtml(person.full_name)}</strong></td>
        <td>${escapeReceptionHtml(storeMap.get(Number(person.store_id)) || `Tienda ${person.store_id}`)}</td>
        <td>${escapeReceptionHtml(posMap.get(String(person.position_id)) || "—")}</td>
        <td>${editable
          ? `<button type="button" class="sched-mini-btn danger" data-del-staff="${escapeReceptionHtml(person.id)}">Eliminar</button>`
          : "<small>Solo lectura</small>"}</td>
      </tr>`).join("");
  }
  renderScheduleStaffTargets(
    filteredStores,
    staffRows,
    isAdminRole()
  );

  tbody.querySelectorAll("[data-del-staff]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = Number(btn.dataset.delStaff);
      const { error } = await sb.from("schedule_staff").delete().eq("id", id);
      if (error) return showToast("Error eliminando persona: " + error.message);
      showToast("Persona eliminada.");
      await loadScheduleModule();
    });
  });
}

function renderScheduleStaffTargets(stores, staffRows, editable) {
  const tbody = $("scheduleStaffTargetTable");
  if (!tbody) return;
  tbody.replaceChildren();

  const activeCountByStore = new Map();
  staffRows.forEach((person) => {
    if (!person.active) return;
    const storeId = Number(person.store_id);
    activeCountByStore.set(storeId, (activeCountByStore.get(storeId) || 0) + 1);
  });

  const hasTarget = (store) =>
    store.staff_target !== null &&
    store.staff_target !== undefined &&
    Number.isInteger(Number(store.staff_target));
  const configuredStores = stores.filter(hasTarget);
  const targetTotal = configuredStores.reduce(
    (total, store) => total + Number(store.staff_target),
    0
  );
  const currentTotal = stores.reduce(
    (total, store) => total + (activeCountByStore.get(Number(store.id)) || 0),
    0
  );
  const missingTotal = configuredStores.reduce(
    (total, store) =>
      total + Math.max(0, Number(store.staff_target) - (activeCountByStore.get(Number(store.id)) || 0)),
    0
  );
  const storesUnderTarget = configuredStores.filter(
    (store) =>
      Number(store.staff_target) > (activeCountByStore.get(Number(store.id)) || 0)
  ).length;

  if ($("scheduleStaffTargetTotal")) {
    $("scheduleStaffTargetTotal").textContent = formatNum(targetTotal);
  }
  if ($("scheduleStaffTargetStores")) {
    $("scheduleStaffTargetStores").textContent =
      `${configuredStores.length} de ${stores.length} tiendas con meta definida`;
  }
  if ($("scheduleStaffCurrentTotal")) {
    $("scheduleStaffCurrentTotal").textContent = formatNum(currentTotal);
  }
  if ($("scheduleStaffMissingTotal")) {
    $("scheduleStaffMissingTotal").textContent = formatNum(missingTotal);
  }
  if ($("scheduleStaffMissingStores")) {
    $("scheduleStaffMissingStores").textContent = `${storesUnderTarget} tienda(s) bajo la meta`;
  }
  if ($("scheduleStaffTargetMeta")) {
    $("scheduleStaffTargetMeta").textContent = editable
      ? "Define la meta por tienda. El conteo considera el personal activo registrado, no el turno seleccionado."
      : "El conteo considera el personal activo registrado, no el turno seleccionado.";
  }

  if (!stores.length) {
    setEmptyTableRow(tbody, "No hay tiendas en los filtros seleccionados.", 8);
    return;
  }

  stores.forEach((store) => {
    const target = hasTarget(store)
      ? Number(store.staff_target)
      : null;
    const current = activeCountByStore.get(Number(store.id)) || 0;
    const missing = target === null ? null : Math.max(0, target - current);
    const row = document.createElement("tr");
    const storeCell = document.createElement("td");
    storeCell.textContent = store.name;
    row.append(storeCell);

    ["inspector_target", "supervisor_target", "operator_target"].forEach((field) => {
      const cell = document.createElement("td");
      if (editable) {
        const input = document.createElement("input");
        input.className = "sched-target-input";
        input.type = "number";
        input.min = "0";
        input.max = "500";
        input.step = "1";
        input.value = String(Number(store[field] || 0));
        input.setAttribute("aria-label", `${field.replace("_target", "")} requeridos en ${store.name}`);
        input.dataset.roleTargetStore = String(store.id);
        input.dataset.roleTargetField = field;
        cell.append(input);
      } else {
        cell.textContent = formatNum(Number(store[field] || 0));
      }
      row.append(cell);
    });

    const targetCell = document.createElement("td");
    if (editable) {
      const input = document.createElement("input");
      input.className = "sched-target-input";
      input.type = "number";
      input.min = "0";
      input.step = "1";
      input.value = target === null ? "" : String(target);
      input.placeholder = "Definir meta";
      input.setAttribute("aria-label", `Meta de personal para ${store.name}`);
      input.dataset.staffTargetStore = String(store.id);
      targetCell.append(input);
    } else {
      targetCell.textContent = target === null ? "No definida" : formatNum(target);
    }
    row.append(targetCell);

    const currentCell = document.createElement("td");
    currentCell.textContent = formatNum(current);
    row.append(currentCell);

    const missingCell = document.createElement("td");
    missingCell.textContent = missing === null ? "—" : formatNum(missing);
    row.append(missingCell);

    const statusCell = document.createElement("td");
    const statusTag = document.createElement("span");
    statusTag.className = `status-tag ${target !== null && missing === 0 ? "success" : ""}`;
    statusTag.textContent = target === null
      ? "Sin meta"
      : missing === 0
        ? "Meta cumplida"
        : "Personal faltante";
    statusCell.append(statusTag);
    row.append(statusCell);
    tbody.append(row);
  });

  tbody.querySelectorAll("[data-staff-target-store]").forEach((input) => {
    input.addEventListener("change", async () => {
      const storeId = Number(input.dataset.staffTargetStore);
      const rawValue = input.value.trim();
      const target = rawValue === "" ? null : Number(rawValue);
      if (target !== null && (!Number.isInteger(target) || target < 0)) {
        showToast("La meta debe ser un número entero igual o mayor que cero.");
        input.value = "";
        return;
      }

      input.disabled = true;
      try {
        const { error } = await sb.rpc("set_store_staff_target", {
          p_store_id: storeId,
          p_staff_target: target,
        });
        if (error) throw error;
        const store = state.visibleStores.find((item) => Number(item.id) === storeId);
        if (store) store.staff_target = target;
        showToast("Meta de personal actualizada.");
        renderScheduleTable();
      } catch (error) {
        console.error("Error guardando meta de personal:", error);
        showToast(`No se pudo guardar la meta: ${error.message || error}`);
        input.disabled = false;
      }
    });
  });

  tbody.querySelectorAll("[data-role-target-store]").forEach((input) => {
    input.addEventListener("change", async () => {
      const storeId = Number(input.dataset.roleTargetStore);
      const field = input.dataset.roleTargetField;
      const target = Number(input.value);
      if (!["inspector_target", "supervisor_target", "operator_target"].includes(field) ||
          !Number.isInteger(target) || target < 0 || target > 500) {
        showToast("La meta por rol debe ser un entero entre 0 y 500.");
        input.value = String(Number(state.visibleStores.find((store) => Number(store.id) === storeId)?.[field] || 0));
        return;
      }
      const store = state.visibleStores.find((item) => Number(item.id) === storeId);
      if (!store) return showToast("La tienda ya no está disponible en tu alcance.");
      const targets = {
        inspector_target: Number(store.inspector_target || 0),
        supervisor_target: Number(store.supervisor_target || 0),
        operator_target: Number(store.operator_target || 0),
        [field]: target,
      };
      input.disabled = true;
      try {
        const { error } = await sb.rpc("set_store_role_targets", {
          p_store_id: storeId,
          p_inspector_target: targets.inspector_target,
          p_supervisor_target: targets.supervisor_target,
          p_operator_target: targets.operator_target,
        });
        if (error) throw error;
        Object.assign(store, targets);
        showToast("Meta por rol actualizada.");
        renderScheduleTable();
      } catch (error) {
        console.error("Error guardando meta por rol:", error);
        showToast(`No se pudo guardar la meta: ${error.message || error}`);
        input.disabled = false;
      }
    });
  });
}

function renderScheduleAttendance() {
  const tbody = $("attendanceTable");
  if (!tbody) return;
  const storeIds = new Set(getFilteredScheduleStores().map((store) => Number(store.id)));
  const staff = state.scheduleStaff.filter((person) =>
    person.active && storeIds.has(Number(person.store_id))
  );
  const attendanceByStaff = new Map(
    state.scheduleAttendance.map((record) => [Number(record.staff_id), record])
  );
  const assignmentsByStaff = new Map(
    state.scheduleAssignments.map((record) => [Number(record.staff_id), record])
  );
  const positions = new Map(state.schedulePositions.map((position) => [
    Number(position.id), position.name,
  ]));
  const shifts = new Map(state.scheduleShifts.map((shift) => [
    Number(shift.id), shift.name,
  ]));
  const stores = new Map(state.stores.map((store) => [
    Number(store.id), store.name,
  ]));
  const statusOptions = ["Asiste", "No asiste", "Llegada tarde", "Libre"];
  const editable = canEditSchedule();
  let apertura = 0;
  let intermedio = 0;
  let cierre = 0;
  let libre = 0;
  tbody.innerHTML = staff.length ? staff.map((person) => {
    const attendance = attendanceByStaff.get(Number(person.id));
    const assignment = assignmentsByStaff.get(Number(person.id));
    const defaultStatus = assignment?.is_day_off ? "Libre" : "";
    const plannedShift = assignment?.is_day_off
      ? "Libre"
      : shifts.get(Number(assignment?.shift_id)) || "Sin turno";
    if (person.active) {
      const shiftName = plannedShift.toLowerCase();
      if (shiftName.includes("apertura")) apertura++;
      else if (shiftName.includes("intermedio")) intermedio++;
      else if (shiftName.includes("cierre")) cierre++;
      else if (assignment?.is_day_off) libre++;
    }
    const shiftOptions = `<option value="">Sin asignar</option>
      <option value="__LIBRE__" ${assignment?.is_day_off ? "selected" : ""}>Libre</option>
      ${getAvailableShifts().map((shift) => `<option value="${shift.id}" ${!assignment?.is_day_off && String(assignment?.shift_id) === String(shift.id) ? "selected" : ""}>${esc(shift.name)}</option>`).join("")}`;
    return `<tr data-attendance-staff="${esc(person.id)}">
      <td>${esc(person.full_name)}</td><td>${esc(stores.get(Number(person.store_id)) || "—")}</td>
      <td>${esc(positions.get(Number(person.position_id)) || "—")}</td>
      <td><select class="sched-shift-select" data-assign-staff="${esc(person.id)}" data-assign-store="${esc(person.store_id)}" ${editable ? "" : "disabled"}>${shiftOptions}</select></td>
      <td><select class="attendance-select" data-attendance-status required ${editable ? "" : "disabled"}>
        <option value="">Selecciona</option>${statusOptions.map((status) =>
          `<option value="${status}" ${((attendance?.status || defaultStatus) === status) ? "selected" : ""}>${status}</option>`
        ).join("")}
      </select></td>
      <td><input class="attendance-reason" data-attendance-reason type="text" maxlength="250"
        value="${esc(attendance?.reason || "")}" aria-label="Motivo breve" ${editable ? "" : "disabled"}></td>
      <td><button class="button button-soft" type="button" data-save-attendance ${editable ? "" : "disabled"}>Guardar</button></td>
    </tr>`;
  }).join("") : '<tr><td colspan="7">No hay personal activo en el alcance seleccionado.</td></tr>';
  if ($("scheduleStaffTotal")) $("scheduleStaffTotal").textContent = String(staff.length);
  if ($("scheduleAperturaCount")) $("scheduleAperturaCount").textContent = String(apertura);
  if ($("scheduleIntermedioCount")) $("scheduleIntermedioCount").textContent = String(intermedio);
  if ($("scheduleCierreLibreCount")) $("scheduleCierreLibreCount").textContent = `${cierre} / ${libre}`;
  tbody.querySelectorAll("[data-assign-staff]").forEach((select) => {
    select.addEventListener("change", async () => {
      const staff_id = Number(select.dataset.assignStaff);
      const store_id = Number(select.dataset.assignStore);
      const work_date = $("scheduleViewDate")?.value || todayISO();
      const is_day_off = select.value === "__LIBRE__";
      if (select.value && !is_day_off && !Number.isInteger(Number(select.value))) {
        return showToast("Ese turno aún no está configurado en la base de datos. Actualiza schedule_shifts antes de asignarlo.");
      }
      const shift_id = select.value && !is_day_off ? Number(select.value) : null;
      const { error } = await sb.from("schedule_assignments").upsert({
        staff_id, store_id, work_date, shift_id, is_day_off,
        updated_by: state.profile?.id || null,
        updated_at: new Date().toISOString(),
      }, { onConflict: "staff_id,work_date" });
      if (error) {
        console.error("Error guardando la asignación del turno:", error);
        return showToast(`Error asignando turno: ${error.message}`);
      }
      showToast("Turno actualizado.");
      await loadScheduleModule();
    });
  });

  const roles = [
    { key: "inspector", title: "Inspectores", target: "inspector_target" },
    { key: "supervisor", title: "Supervisores", target: "supervisor_target" },
    { key: "operator", title: "Operadores", target: "operator_target" },
  ];
  const metrics = $("roleHeadcountMetrics");
  if (metrics) {
    metrics.innerHTML = roles.map(({ key, title, target }) => {
      const members = staff.filter((person) => {
        const roleName = (positions.get(Number(person.position_id)) || "").toLowerCase();
        return key === "operator"
          ? /operador|operator|cecom/.test(roleName)
          : roleName.includes(key === "inspector" ? "inspector" : "supervisor");
      });
      const present = members.filter((person) =>
        ["Asiste", "Llegada tarde"].includes(attendanceByStaff.get(Number(person.id))?.status)
      ).length;
      const required = getFilteredScheduleStores().reduce(
        (sum, store) => sum + Math.max(0, Number(store[target] || 0)), 0
      );
      const targetText = required > 0 ? `${present} / ${required}` : `${present} / Sin meta`;
      const missing = required > 0 ? Math.max(0, required - present) : "—";
      return `<article class="metric-card"><div class="metric-top"><span class="metric-label">${title.toUpperCase()}</span></div>
        <strong class="metric-value">${targetText}</strong><small>Presentes / requeridos · faltan ${missing}</small></article>`;
    }).join("");
  }

  const availabilityPanel = $("shiftAvailabilityPanel");
  if (!availabilityPanel) return;
  const nationalRoles = ["admin", "cecom", "gerente", "manager", "national_manager", "gerente_nacional"];
  availabilityPanel.style.display = hasAnyRole(nationalRoles) ? "" : "none";
  if (availabilityPanel.style.display === "none") return;
  const shiftRows = $("shiftAvailabilityTable");
  if (!shiftRows) return;
  const assigned = state.scheduleAssignments.filter((assignment) =>
    !assignment.is_day_off && storeIds.has(Number(
      state.scheduleStaff.find((person) => Number(person.id) === Number(assignment.staff_id))?.store_id
    ))
  );
  const presentIds = new Set(state.scheduleAttendance
    .filter((record) => ["Asiste", "Llegada tarde"].includes(record.status))
    .map((record) => Number(record.staff_id)));
  const shiftNames = new Map(state.scheduleShifts.map((shift) => [
    Number(shift.id), shift.name,
  ]));
  const shiftsToShow = state.scheduleShifts.length
    ? state.scheduleShifts
    : [{ id: -1, name: "Sin turno configurado" }];
  shiftRows.innerHTML = shiftsToShow.map((shift) => {
    const forShift = assigned.filter((assignment) =>
      Number(assignment.shift_id) === Number(shift.id)
    );
    const countRole = (pattern) => {
      const members = forShift.filter((assignment) => {
        const person = state.scheduleStaff.find((item) => Number(item.id) === Number(assignment.staff_id));
        return pattern.test((positions.get(Number(person?.position_id)) || "").toLowerCase());
      });
      const present = members.filter((assignment) => presentIds.has(Number(assignment.staff_id))).length;
      return `${present} presentes / ${members.length} programados`;
    };
    return `<tr><td>${esc(shiftNames.get(Number(shift.id)) || shift.name)}</td>
      <td>${countRole(/supervisor/)}</td><td>${countRole(/operador|operator|cecom/)}</td></tr>`;
  }).join("");
}

async function loadScheduleModule() {
  const dateVal = $("scheduleViewDate")?.value || todayISO();
  const [positionsResult, shiftsResult, staffResult, assignmentsResult, attendanceResult] = await Promise.all([
    sb.from("schedule_positions").select("*").eq("active", true).order("name"),
    sb.from("schedule_shifts").select("*").eq("active", true).order("id"),
    sb.from("schedule_staff").select("*").order("full_name"),
    sb.from("schedule_assignments").select("*").eq("work_date", dateVal),
    sb.from("schedule_attendance").select("staff_id,store_id,work_date,status,reason,marked_by,updated_at").eq("work_date", dateVal),
  ]);

  const error = [positionsResult, shiftsResult, staffResult, assignmentsResult, attendanceResult]
    .find((result) => result.error)?.error;
  if (error) {
    const attendance = $("attendanceTable");
    if (attendance) attendance.innerHTML = `<tr><td colspan="7">No se pudo cargar horarios y asistencia: ${esc(error.message)}</td></tr>`;
    showToast(`Error cargando horarios y asistencia: ${error.message}`);
    return false;
  }
  state.schedulePositions = positionsResult.data || [];
  state.scheduleShifts = shiftsResult.data || [];
  state.scheduleStaff = staffResult.data || [];
  state.scheduleAssignments = assignmentsResult.data || [];
  state.scheduleAttendance = attendanceResult.data || [];

  populateScheduleDropdowns();
  renderScheduleTable();
  renderScheduleAttendance();
  if (!state.scheduleAttendanceChannel) {
    state.scheduleAttendanceChannel = sb
      .channel(`schedule-live-${state.profile?.id || "session"}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "schedule_attendance" }, () => {
        if ($("page-horarios")?.classList.contains("active")) loadScheduleModule();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "schedule_assignments" }, () => {
        if ($("page-horarios")?.classList.contains("active")) loadScheduleModule();
      })
      .subscribe();
  }
  return true;
}

async function saveScheduleAttendance(button) {
  const row = button.closest("[data-attendance-staff]");
  if (!row) return;
  const status = row.querySelector("[data-attendance-status]")?.value;
  const reason = row.querySelector("[data-attendance-reason]")?.value.trim() || "";
  if (!["Asiste", "No asiste", "Llegada tarde", "Libre"].includes(status)) {
    return showToast("Selecciona un estado de asistencia válido.");
  }
  button.disabled = true;
  const staffId = Number(row.dataset.attendanceStaff);
  const workDate = $("scheduleViewDate")?.value || todayISO();
  try {
    const { data: attendanceId, error } = await sb.rpc("mark_schedule_attendance", {
      p_staff_id: staffId,
      p_work_date: workDate,
      p_status: status,
      p_reason: reason,
    });
    if (error) throw error;
    if (!attendanceId) throw new Error("La función no devolvió el identificador de asistencia.");
    const refreshed = await loadScheduleModule();
    if (!refreshed) throw new Error("No se pudo verificar el registro después de guardarlo.");
    const savedRecord = state.scheduleAttendance.find((record) =>
      Number(record.staff_id) === staffId &&
      String(record.store_id) === String(row.querySelector("[data-assign-store]")?.dataset.assignStore) &&
      record.work_date === workDate &&
      record.status === status
    );
    if (!savedRecord) {
      throw new Error("El registro no aparece al volver a consultar la asistencia. Verifica las políticas RLS.");
    }
    showToast(`Asistencia guardada para ${row.cells[0]?.textContent?.trim() || "la persona"}.`);
  } catch (error) {
    console.error("Error guardando o verificando la asistencia:", error);
    showToast(`No se pudo confirmar el guardado de asistencia: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

function formatVisitDuration(enteredAt, exitedAt) {
  const start = new Date(enteredAt).getTime();
  const end = exitedAt ? new Date(exitedAt).getTime() : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return "—";
  const minutes = Math.floor((end - start) / 60_000);
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

async function loadAdHocVisits() {
  const tbody = $("adhocVisitsTable");
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="8">Cargando visitas…</td></tr>';
  const { data, error } = await sb
    .from("ad_hoc_store_visits")
    .select("id,store_id,visitor_type,visitor_name,visitor_position,reason,entered_at,exited_at,store:stores(name)")
    .order("entered_at", { ascending: false })
    .limit(250);
  if (error) {
    tbody.innerHTML = `<tr><td colspan="8">No se pudieron cargar las visitas: ${esc(error.message)}</td></tr>`;
    $("adhocVisitsMeta").textContent = "Aplica la migración pilot-comprehensive-updates.sql.";
    return;
  }
  $("adhocVisitsMeta").textContent = `${data.length} visita(s) registradas.`;
  if (!state.adHocDurationTimer) {
    state.adHocDurationTimer = setInterval(() => {
      if (!$("page-visitas-imprevistas")?.classList.contains("active")) return;
      document.querySelectorAll("[data-adhoc-duration]").forEach((duration) => {
        duration.textContent = formatVisitDuration(duration.dataset.adhocDuration, null);
      });
    }, 60_000);
  }
  tbody.innerHTML = data.length ? data.map((visit) => {
    const entered = new Date(visit.entered_at);
    const exited = visit.exited_at ? new Date(visit.exited_at) : null;
    const open = !exited;
    return `<tr><td>${visit.visitor_type === "director" ? "Directivo" : "Coordinador"}</td>
      <td>${esc(visit.visitor_name)}</td><td>${esc(visit.visitor_position || "—")}</td><td>${esc(visit.store?.name || storeLabel(visit.store_id))}</td>
      <td>${esc(visit.reason)}</td><td>${entered.toLocaleString("es-VE")}</td>
      <td>${exited ? `${exited.toLocaleString("es-VE")} · ${formatVisitDuration(visit.entered_at, visit.exited_at)}` : `En tienda · <span data-adhoc-duration="${esc(visit.entered_at)}">${formatVisitDuration(visit.entered_at, null)}</span>`}</td>
      <td>${open ? `<button class="button button-soft" type="button" data-close-adhoc="${esc(visit.id)}">Registrar salida</button>` : "Cerrada"}</td></tr>`;
  }).join("") : '<tr><td colspan="8">No hay visitas imprevistas registradas.</td></tr>';
}
window.loadAdHocVisits = loadAdHocVisits;

async function closeAdHocVisit(button) {
  const id = Number(button.dataset.closeAdhoc);
  if (!id) return;
  button.disabled = true;
  const { error } = await sb.rpc("close_ad_hoc_visit", { p_visit_id: id });
  if (error) {
    button.disabled = false;
    return showToast(`No se pudo registrar la salida: ${error.message}`);
  }
  showToast("Salida registrada.");
  await loadAdHocVisits();
}

function getSelectedFuelStore() {
  const storeId = Number($("fuelStore")?.value);
  return state.visibleStores.find((s) => Number(s.id) === storeId) || null;
}

async function updateCurrentUserPresence() {
  const profileId = state.profile?.id;
  if (!profileId) return;
  const { error } = await sb.from("user_presence").upsert(
    { profile_id: profileId, last_seen_at: new Date().toISOString() },
    { onConflict: "profile_id" }
  );
  if (error) {
    state.presenceWriteError =
      `No se pudo registrar tu conexión: ${error.message}. Revisa user-presence.sql y las políticas RLS.`;
    console.error("No se pudo actualizar la presencia del usuario:", error);
    const presenceMeta = $("userPresenceMeta");
    if (presenceMeta && isAdminRole()) {
      presenceMeta.textContent = state.presenceWriteError;
    }
  } else {
    state.presenceWriteError = "";
  }
}

async function startUserPresenceHeartbeat() {
  if (state.presenceHeartbeatTimer) clearInterval(state.presenceHeartbeatTimer);
  if (!state.presenceVisibilityListenerBound) {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") updateCurrentUserPresence();
    });
    state.presenceVisibilityListenerBound = true;
  }

  await updateCurrentUserPresence();
  state.presenceHeartbeatTimer = setInterval(() => {
    updateCurrentUserPresence();
    if (
      isAdminRole() &&
      $("page-usuarios")?.classList.contains("active")
    ) {
      loadUsers();
    }
  }, 30_000);
}

function updateFuelCapacityDisplay() {
  const store = getSelectedFuelStore();
  if (!store) {
    if ($("internalCapacity")) $("internalCapacity").textContent = "—";
    if ($("externalCapacity")) $("externalCapacity").textContent = "—";
    if ($("totalCapacity")) $("totalCapacity").textContent = "—";
    if ($("capInternalInput")) $("capInternalInput").value = "";
    if ($("capExternalInput")) $("capExternalInput").value = "";
    if ($("fuelPercent")) $("fuelPercent").textContent = "—";
    if ($("fuelProgress")) $("fuelProgress").style.width = "0%";
    if ($("fuelStatus")) $("fuelStatus").textContent = "Selecciona una tienda para ver la capacidad.";
    return;
  }
  const internal = Number(store.internal_tank_l ?? store.internal_capacity ?? 0);
  const external = Number(store.external_tank_l ?? store.external_capacity ?? 0);
  const total = internal + external;

  if ($("internalCapacity")) $("internalCapacity").textContent = `${formatNum(internal)} L`;
  if ($("externalCapacity")) $("externalCapacity").textContent = `${formatNum(external)} L`;
  if ($("totalCapacity")) $("totalCapacity").textContent = `${formatNum(total)} L`;
  if ($("capInternalInput")) $("capInternalInput").value = internal;
  if ($("capExternalInput")) $("capExternalInput").value = external;

  const avail = Number($("fuelAvailable")?.value || 0);
  const pct = total > 0 ? Math.min(100, Math.round((avail / total) * 100)) : 0;
  if ($("fuelPercent")) $("fuelPercent").textContent = avail > 0 ? `${pct}%` : "—";
  if ($("fuelProgress")) $("fuelProgress").style.width = `${pct}%`;
  if ($("fuelStatus")) {
    $("fuelStatus").textContent =
      avail <= 0
        ? "Agrega la lectura del medidor para calcular el nivel."
        : pct < 25
        ? "Nivel crítico — requiere recarga."
        : pct < 50
        ? "Nivel medio — monitorear."
        : "Nivel óptimo.";
  }
}

async function loadUsers() {
  if (!hasAnyRole(["admin", "coordinator", "supervisor"])) return;
  const tbody = $("usersTable");
  const { data, error } = await sb
    .from("profiles")
    .select("id, username, full_name, phone_number, role, region_id, store_id, active, ui_color")
    .order("created_at", { ascending: false });

  if (error) {
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="7">No se pudieron cargar los usuarios: ${esc(error.message)}</td></tr>`;
    }
    showToast("Error cargando usuarios: " + error.message);
    return;
  }

  state.profiles = (data || []).map((profile) => ({
    ...profile,
    role: normalizeRole(profile.role),
  }));
  if (!tbody) return;
  state.userPresence = new Map();
  let presenceLoadError = false;
  if (isAdminRole() && state.profiles.length) {
    const { data: presenceRows, error: presenceError } = await sb
      .from("user_presence")
      .select("profile_id,last_seen_at")
      .in("profile_id", state.profiles.map((user) => user.id));
    if (presenceError) {
      presenceLoadError = true;
      console.error("Error cargando conexión de usuarios:", presenceError);
      const presenceMeta = $("userPresenceMeta");
      if (presenceMeta) {
        presenceMeta.textContent =
          `No se pudo cargar el estado de conexión: ${presenceError.message}. Revisa que aplicaste user-presence.sql.`;
      }
    } else {
      state.userPresence = new Map(
        (presenceRows || []).map((row) => [String(row.profile_id), row.last_seen_at])
      );
      const onlineCount = state.profiles.filter((user) => {
        const lastSeen = state.userPresence.get(String(user.id));
        return user.active && lastSeen && Date.now() - new Date(lastSeen).getTime() <= 90_000;
      }).length;
      const presenceMeta = $("userPresenceMeta");
      if (presenceMeta) {
        presenceMeta.textContent =
          state.presenceWriteError ||
          `${onlineCount} de ${state.profiles.length} usuarios en línea · pasa a desconectado tras 90 s sin señal.`;
      }
    }
  }

  if (isAdminRole()) {
    const editSelect = $("editUserSelect");
    if (editSelect) {
      const previouslySelected = editSelect.value;
      editSelect.replaceChildren(
        ...state.profiles
          .filter((user) => user.id !== state.profile.id && (isAdminRole() && state.profile.role === "super_admin" || user.role !== "admin"))
          .map((user) => new Option(user.username, user.id))
      );
      if (state.profiles.some((user) => user.id === previouslySelected)) {
        editSelect.value = previouslySelected;
      }
      populateEditUserForm();
    }
  }

  tbody.innerHTML = state.profiles.length ? state.profiles
    .map((u) => {
      const lastSeen = state.userPresence.get(String(u.id));
      const isOnline = Boolean(u.active && lastSeen && Date.now() - new Date(lastSeen).getTime() <= 90_000);
      const connectionStatus = !isAdminRole()
        ? "—"
        : presenceLoadError
          ? "No disponible"
          : isOnline
            ? `En línea · ${new Date(lastSeen).toLocaleTimeString("es-VE")}`
            : lastSeen
              ? `Desconectado · ${new Date(lastSeen).toLocaleString("es-VE")}`
              : "Sin conexión registrada";
      return `
      <tr>
        <td><strong>${u.username}</strong></td>
        <td>${u.full_name}</td>
        <td>${esc(u.phone_number || "—")}</td>
        <td>${ROLE_LABELS[u.role] || u.role}</td>
        <td><span class="status-tag ${u.active ? "success" : ""}">${u.active ? "Activo" : "Bloqueado"}</span></td>
        <td>${isAdminRole()
          ? `<span class="status-tag ${isOnline ? "success" : ""}">${connectionStatus}</span>`
          : "—"}</td>
        <td>
          ${
            u.id === state.profile.id
              ? "<small>Tu cuenta</small>"
              : u.role === "admin" && state.profile.role !== "super_admin"
              ? "<small>Cuenta administrativa protegida</small>"
              : `${isAdminRole() ? `<button class="button button-soft" data-edit-user="${u.id}" type="button">Editar</button> ` : ""}
                 <button class="button button-soft" data-toggle-user="${u.id}" data-active="${u.active ? "0" : "1"}" type="button">${
                   u.active ? "Bloquear" : "Activar"
                 }</button>${state.profile.role === "super_admin" ? ` <button class="button button-danger" data-delete-user="${u.id}" type="button">Eliminar</button>` : ""}`
          }
        </td>
      </tr>`
    })
    .join("") : '<tr><td colspan="7">No hay perfiles visibles. Verifica las políticas RLS de public.profiles.</td></tr>';

  tbody.querySelectorAll("[data-edit-user]").forEach((btn) => {
    btn.addEventListener("click", () => {
      populateEditUserForm(btn.getAttribute("data-edit-user"));
      document.querySelector('.users-tab[data-tab="editar"]')?.click();
      $("editUserCard")?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  });

  tbody.querySelectorAll("[data-toggle-user]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target_user_id = btn.getAttribute("data-toggle-user");
      const active = btn.getAttribute("data-active") === "1";
      try {
        await callManageUsers({ action: "toggle_active", target_user_id, active });
        showToast(active ? "Usuario reactivado" : "Usuario bloqueado");
        loadUsers();
      } catch (err) {
        showToast("Error: " + err.message);
      }
    });
  });

  tbody.querySelectorAll("[data-delete-user]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target_user_id = btn.getAttribute("data-delete-user");
      const target = state.profiles.find((profile) => profile.id === target_user_id);
      if (!target || target.id === state.profile.id) return;
      if (!window.confirm(`Se eliminará permanentemente la cuenta ${target.username}. Esta acción no se puede deshacer. ¿Continuar?`)) return;
      try {
        await callManageUsers({ action: "delete", target_user_id });
        showToast(`Cuenta ${target.username} eliminada.`);
        await loadUsers();
      } catch (error) {
        showToast("Error eliminando cuenta: " + error.message);
      }
    });
  });
}

async function loadPendingRegistrationRequests() {
  const panel = $("pendingRegistrationsPanel");
  const tbody = $("pendingRegistrationsTable");
  if (!panel || !tbody || !isAdminRole()) return;
  panel.hidden = false;
  const { data, error } = await sb
    .from("pending_registrations")
    .select("user_id,username,full_name,identity_number,phone_number,employee_id,requested_at")
    .eq("status", "pending")
    .order("requested_at", { ascending: true });
  if (error) {
    tbody.innerHTML = `<tr><td colspan="7">No se pudieron cargar solicitudes: ${esc(error.message)}</td></tr>`;
    return;
  }
  const roleOptions = ["operator", "supervisor", "coordinator", "cecom", ...(state.profile.role === "super_admin" ? ["admin"] : [])]
    .map((role) => `<option value="${role}">${esc(ROLE_LABELS[role] || role)}</option>`).join("");
  tbody.innerHTML = (data || []).map((request) => `
    <tr>
      <td><strong>${esc(request.username)}</strong><br>${esc(request.full_name)}</td>
      <td>${esc(request.identity_number)}</td>
      <td>${esc(request.phone_number)}</td>
      <td><select data-pending-role="${esc(request.user_id)}">${roleOptions}</select></td>
      <td><select data-pending-region="${esc(request.user_id)}"><option value="">Sin región</option>${state.regions.map((region) => `<option value="${region.id}">${esc(region.name)}</option>`).join("")}</select></td>
      <td><select data-pending-store="${esc(request.user_id)}"><option value="">Sin tienda</option>${state.stores.map((store) => `<option value="${store.id}">${esc(store.name)}</option>`).join("")}</select></td>
      <td><button class="button button-primary" type="button" data-approve-registration="${esc(request.user_id)}">Aprobar</button></td>
    </tr>`).join("") || '<tr><td colspan="7">No hay solicitudes pendientes.</td></tr>';
  tbody.querySelectorAll("[data-approve-registration]").forEach((button) => {
    button.addEventListener("click", async () => {
      const userId = button.dataset.approveRegistration;
      const role = tbody.querySelector(`[data-pending-role="${CSS.escape(userId)}"]`)?.value;
      const regionId = tbody.querySelector(`[data-pending-region="${CSS.escape(userId)}"]`)?.value || null;
      const storeId = tbody.querySelector(`[data-pending-store="${CSS.escape(userId)}"]`)?.value || null;
      button.disabled = true;
      try {
        const { error: approveError } = await sb.rpc("approve_pending_registration", {
          p_user_id: userId,
          p_role: role,
          p_region_id: regionId ? Number(regionId) : null,
          p_store_id: storeId ? Number(storeId) : null,
        });
        if (approveError) throw approveError;
        showToast("Solicitud aprobada y perfil creado.");
        await Promise.all([loadPendingRegistrationRequests(), loadUsers()]);
      } catch (approveError) {
        showToast(`No se pudo aprobar: ${approveError.message}`);
        button.disabled = false;
      }
    });
  });
}

async function loadFuelLogs() {
  const tbody = $("fuelTable");
  if (!tbody) return;
  const { data, error } = await sb
    .from("fuel_reports")
    .select("*")
    .order("report_date", { ascending: false })
    .limit(1000);
  if (error) {
    console.warn("fuel_reports no disponible:", error.message);
    state.fuelLogs = [];
    if ($("fuelReportedStores")) $("fuelReportedStores").textContent = "—";
    if ($("fuelPendingStores")) $("fuelPendingStores").textContent = "—";
    if ($("fuelLowStores")) $("fuelLowStores").textContent = "—";
    if ($("fuelReportedCount")) $("fuelReportedCount").textContent = `Error consultando reportes: ${error.message}`;
  } else {
    state.fuelLogs = data || [];
  }

  const fuelStores = state.visibleStores.filter(
    (store) => !["el marqués", "el marques"].includes((store.name || "").toLowerCase())
  );
  const latestByStore = new Map();
  state.fuelLogs.forEach((report) => {
    const storeId = Number(report.store_id);
    if (!latestByStore.has(storeId)) latestByStore.set(storeId, report);
  });
  let reportedCount = 0;
  let lowCount = 0;
  tbody.innerHTML = fuelStores
    .map((store) => {
      const last = latestByStore.get(Number(store.id));
      const total = Number(store.internal_tank_l ?? 0) + Number(store.external_tank_l ?? 0);
      const avail = last ? Number(last.available_liters ?? last.available_l ?? 0) : null;
      const pct = total > 0 && avail !== null ? Math.round((avail / total) * 100) : null;
      if (last) reportedCount++;
      if (pct !== null && pct < 25) lowCount++;
      return `
        <tr>
          <td><strong>${store.name}</strong></td>
          <td>${avail !== null ? `${formatNum(avail)} L` : "Sin reporte"}</td>
          <td>${pct !== null ? `${pct}%` : "—"}</td>
          <td>${last?.reported_by_name || "—"}</td>
          <td><span class="status-tag ${pct !== null && pct >= 25 ? "success" : ""}">${
            pct === null ? "Pendiente" : pct < 25 ? "Bajo" : "Al día"
          }</span></td>
        </tr>`;
    })
    .join("");
  if (!error) {
    if ($("fuelReportedStores")) $("fuelReportedStores").textContent = formatNum(reportedCount);
    if ($("fuelPendingStores")) $("fuelPendingStores").textContent = formatNum(fuelStores.length - reportedCount);
    if ($("fuelLowStores")) $("fuelLowStores").textContent = formatNum(lowCount);
    if ($("fuelReportedCount")) {
      $("fuelReportedCount").textContent = `${reportedCount} con reporte de ${fuelStores.length} tiendas`;
    }
  }
}

async function loadControlFinalModule() {
  const tbody = $("controlFinalTable");
  if (!tbody) return;

  const { data: tpl } = await sb
    .from("form_templates")
    .select("id")
    .eq("code", "REC-FIN")
    .maybeSingle();

  if (!tpl?.id) {
    tbody.innerHTML = '<tr><td colspan="5">Crea la plantilla REC-FIN en form_templates.</td></tr>';
    return;
  }

  const visibleIds = new Set((state.visibleStores || state.stores || []).map((s) => Number(s.id)));
  const storeMap = new Map((state.stores || []).map((s) => [Number(s.id), s.name]));

  const { data: rows, error } = await sb
    .from("form_submissions")
    .select("store_id, answers_json, submitted_at")
    .eq("template_id", tpl.id)
    .order("submitted_at", { ascending: false })
    .limit(100);

  if (error) {
    tbody.innerHTML = `<tr><td colspan="4">Error: ${error.message}</td></tr>`;
    return;
  }

  const filtered = (rows || []).filter((r) => visibleIds.has(Number(r.store_id)));
  let totalUsd = 0;
  let totalBs = 0;
  let totalCases = 0;

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="4">Sin registros de control final aún.</td></tr>';
  } else {
    tbody.innerHTML = filtered
      .slice(0, 30)
      .map((r) => {
        const a = r.answers_json || {};
        const bs = Number(a.monto_recuperado_bs ?? a.recuperacion_bs ?? 0) || 0;
        const rate = Number(a.tasa_bcv ?? 0) || 0;
        const usd = Number(a.monto_recuperado_usd ?? (rate > 0 ? bs / rate : 0)) || 0;
        const cases = Number(a.casos_recuperados ?? 1) || 0;
        totalUsd += usd;
        totalBs += bs;
        totalCases += cases;

        return `
          <tr>
            <td><strong>${storeMap.get(Number(r.store_id)) || `Tienda ${r.store_id}`}</strong></td>
            <td>${formatNum(bs)} Bs</td>
            <td>${rate > 0 ? rate.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—"}</td>
            <td><strong>$${usd.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></td>
          </tr>`;
      })
      .join("");
  }

  if ($("cfTotalBs")) $("cfTotalBs").textContent = `${formatNum(totalBs)} Bs`;
  if ($("cfTotalUsd")) {
    $("cfTotalUsd").textContent = `$${totalUsd.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if ($("cfTotalCases")) $("cfTotalCases").textContent = formatNum(totalCases);
}

function subscribeAlarms() {
  if (state.alarmChannel) sb.removeChannel(state.alarmChannel);
  state.alarmChannel = sb
    .channel("rio-alarms")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "alert_triggers" }, (payload) => {
      const row = payload.new || {};
      startAlarmUI(
        row.title || "Alerta CECOM / Admin",
        row.message || "Revisar reportes pendientes de gasoil / cierre."
      );
    })
    .subscribe();
}

function subscribeStoreOperationEvents() {
  if (state.operationEventChannel) sb.removeChannel(state.operationEventChannel);
  state.operationEventChannel = sb
    .channel("rio-store-operation-events")
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "store_operation_events" },
      (payload) => {
        const record = payload.new || {};
        if (record.is_restoration) return;
        const eventLabel = storeOperationEventLabel(record.event_type).toLowerCase();
        const storeName =
          record.store_name ||
          state.visibleStores.find((store) => String(store.id) === String(record.store_id))?.name ||
          `Tienda ${record.store_id || ""}`;
        const message = `${record.created_by_name || "Un usuario"} registró la ${eventLabel} de ${storeName}.` +
          (record.observation ? ` ${record.observation}` : "");
        startAlarmUI(`Aviso de ${eventLabel} · ${storeName}`, message);
        loadStoreOperationNotifications();
        if ($("page-aperturas-cierres")?.classList.contains("active")) {
          loadStoreOperationEvents();
        }
        if ($("page-dashboard")?.classList.contains("active")) {
          refreshDashboardStoreOperationEvents(getDashboardFilteredStores());
        }
      }
    )
    .subscribe();
}

function subscribeStoreOperationNotifications() {
  if (!hasAnyRole(["admin", "cecom", "coordinator"])) return;
  if (state.operationNotificationChannel) sb.removeChannel(state.operationNotificationChannel);
  state.operationNotificationChannel = sb
    .channel(`rio-store-operation-notifications-${state.profile.id}`)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "store_operation_notifications",
        filter: `recipient_profile_id=eq.${state.profile.id}`,
      },
      () => loadStoreOperationNotifications()
    )
    .subscribe();
}

function getDashboardFilteredStores() {
  const regionId = $("dashboardRegion")?.value || "";
  const selectedStoreId = $("dashboardStore")?.value || "";
  return getStoresForRegion(regionId).filter(
    (store) => !selectedStoreId || String(store.id) === selectedStoreId
  );
}

async function refreshDashboardStoreOperationEvents(stores) {
  const panel = $("dashboardStoreEventsPanel");
  const tableBody = $("dashboardStoreEventsTable");
  const meta = $("dashboardStoreEventsMeta");
  const openedMetric = $("dashStoreOpened");
  const preopeningMetric = $("dashStorePreopening");
  const closedMetric = $("dashStoreClosed");
  const openedMeta = $("dashStoreOpenedMeta");
  const preopeningMeta = $("dashStorePreopeningMeta");
  const closedMeta = $("dashStoreClosedMeta");
  if (!panel || !tableBody || !meta) return;
  if (!hasAnyRole(["admin", "cecom", "coordinator"])) return;
  const selectedDate = $("dashboardDate")?.value || todayISO();
  const selectedDateLabel = new Date(`${selectedDate}T00:00:00`).toLocaleDateString("es-VE");
  if (!stores.length) {
    meta.textContent = "No hay tiendas en los filtros seleccionados.";
    setEmptyTableRow(tableBody, "No hay tiendas en este filtro.", 6);
    if (openedMetric) openedMetric.textContent = "0";
    if (preopeningMetric) preopeningMetric.textContent = "0";
    if (closedMetric) closedMetric.textContent = "0";
    if (openedMeta) openedMeta.textContent = `0 tiendas · ${selectedDateLabel}`;
    if (preopeningMeta) preopeningMeta.textContent = `0 tiendas · ${selectedDateLabel}`;
    if (closedMeta) closedMeta.textContent = `0 tiendas · ${selectedDateLabel}`;
    return;
  }

  meta.textContent = "Consultando los 20 avisos más recientes...";
  try {
    const storeIds = stores.map((store) => store.id);
    const [recentResult, dayEvents] = await Promise.all([
      sb
      .from("store_operation_events")
      .select("store_id,store_name,event_type,observation,created_by_name,created_at")
      .in("store_id", storeIds)
      .eq("is_restoration", false)
      .order("created_at", { ascending: false })
      .limit(20),
      (async () => {
        const events = [];
        const pageSize = 1000;
        const from = new Date(`${selectedDate}T00:00:00`).toISOString();
        const to = new Date(`${selectedDate}T23:59:59.999`).toISOString();
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await sb
            .from("store_operation_events")
            .select("id,store_id,event_type,created_at")
            .in("store_id", storeIds)
            .eq("is_restoration", false)
            .gte("created_at", from)
            .lte("created_at", to)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(offset, offset + pageSize - 1);
          if (error) throw error;
          events.push(...(data || []));
          if (!data || data.length < pageSize) break;
        }
        return events;
      })(),
    ]);
    if (recentResult.error) throw recentResult.error;

    const latestEventByStore = new Map();
    dayEvents.forEach((event) => {
      const storeId = String(event.store_id);
      if (!latestEventByStore.has(storeId)) latestEventByStore.set(storeId, event);
    });
    const openedCount = Array.from(latestEventByStore.values())
      .filter((event) => event.event_type === "opening").length;
    const preopeningCount = Array.from(latestEventByStore.values())
      .filter((event) => event.event_type === "pre_opening").length;
    const closedCount = Array.from(latestEventByStore.values())
      .filter((event) => event.event_type === "closing").length;
    if (openedMetric) openedMetric.textContent = formatNum(openedCount);
    if (preopeningMetric) preopeningMetric.textContent = formatNum(preopeningCount);
    if (closedMetric) closedMetric.textContent = formatNum(closedCount);
    if (openedMeta) openedMeta.textContent = `de ${stores.length} tiendas · ${selectedDateLabel}`;
    if (preopeningMeta) preopeningMeta.textContent = `de ${stores.length} tiendas · ${selectedDateLabel}`;
    if (closedMeta) closedMeta.textContent = `de ${stores.length} tiendas · ${selectedDateLabel}`;

    const events = recentResult.data || [];
    tableBody.replaceChildren();
    if (!events.length) {
      meta.textContent = `Sin movimientos recientes en las tiendas filtradas · conteo del ${selectedDateLabel}.`;
      setEmptyTableRow(tableBody, "No hay avisos recientes.", 6);
      return;
    }

    const regionById = new Map(state.regions.map((region) => [String(region.id), region.name]));
    const storeById = new Map(stores.map((store) => [String(store.id), store]));
    events.forEach((record) => {
      const store = storeById.get(String(record.store_id));
      const row = document.createElement("tr");
      [
        formatCashDate(record.created_at),
        record.store_name || store?.name || `Tienda ${record.store_id}`,
        store ? regionById.get(String(store.region_id)) || "—" : "—",
        storeOperationEventLabel(record.event_type),
        record.created_by_name || "Usuario",
        record.observation || "—",
      ].forEach((value) => {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(cell);
      });
      tableBody.append(row);
    });
    meta.textContent = `Últimos ${events.length} avisos · indicadores del ${selectedDateLabel} · actualizado en vivo con los filtros de región y tienda.`;
  } catch (error) {
    console.error("Error cargando movimientos de tienda del Resumen:", error);
    meta.textContent = `No se pudo cargar el resumen en vivo: ${error.message || error}`;
    if (openedMetric) openedMetric.textContent = "—";
    if (preopeningMetric) preopeningMetric.textContent = "—";
    if (closedMetric) closedMetric.textContent = "—";
    if (openedMeta) openedMeta.textContent = "Error consultando aperturas";
    if (preopeningMeta) preopeningMeta.textContent = "Error consultando preaperturas";
    if (closedMeta) closedMeta.textContent = "Error consultando cierres";
    setEmptyTableRow(tableBody, `Error: ${error.message || error}`, 6);
  }
}

window.refreshDashboardIndicators = async () => {
  const dashboardEndDate = $("dashboardDate")?.value || todayISO();
  const dashboardPeriodDays = Math.max(1, Number($("dashboardPeriod")?.value || 7));
  const dashboardStart = new Date(`${dashboardEndDate}T00:00:00`);
  dashboardStart.setDate(dashboardStart.getDate() - dashboardPeriodDays + 1);
  const dashboardStartDate = [
    dashboardStart.getFullYear(),
    String(dashboardStart.getMonth() + 1).padStart(2, "0"),
    String(dashboardStart.getDate()).padStart(2, "0"),
  ].join("-");
  const selectedRegionId = $("dashboardRegion")?.value || "";
  const selectedStoreId = $("dashboardStore")?.value || "";
  const dashboardStores = getStoresForRegion(selectedRegionId).filter(
    (store) => !selectedStoreId || String(store.id) === selectedStoreId
  );
  const dashboardStoreIds = new Set(dashboardStores.map((store) => Number(store.id)));

  await Promise.all([
    refreshDashboardCashOperations(dashboardStores),
    refreshDashboardStoreOperationEvents(dashboardStores),
  ]);

  const { data: tpls } = await sb
    .from("form_templates")
    .select("id, code")
    .in("code", ["CLI-CNT", "HUR-REG", "REC-FIN", "ARQ-PMV"]);

  if (!tpls?.length) return;
  const idByCode = Object.fromEntries(tpls.map((t) => [t.code, t.id]));
  const ids = Object.values(idByCode).filter(Boolean);

  let rows = [];
  if (dashboardStoreIds.size) {
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data: subs, error } = await sb
        .from("form_submissions")
        .select("template_id, store_id, status, answers_json, submitted_at")
        .in("template_id", ids)
        .in("store_id", Array.from(dashboardStoreIds))
        .gte("submitted_at", new Date(`${dashboardStartDate}T00:00:00`).toISOString())
        .lte("submitted_at", new Date(`${dashboardEndDate}T23:59:59.999`).toISOString())
        .order("submitted_at", { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (error) {
        showToast("Error cargando indicadores: " + error.message);
        return;
      }
      rows.push(...(subs || []));
      if (!subs || subs.length < pageSize) break;
    }
  }

  const storeMap = new Map((state.stores || []).map((s) => [Number(s.id), s.name]));
  const visibleIds = dashboardStoreIds;

  // 1. Conteo de clientes
  const cliLatest = new Map();
  const cliLatestRows = new Map();
  rows
    .filter((r) => r.template_id === idByCode["CLI-CNT"] && visibleIds.has(Number(r.store_id)))
    .forEach((r) => {
      const sid = Number(r.store_id);
      if (!cliLatest.has(sid)) {
        cliLatest.set(sid, r.answers_json || {});
        cliLatestRows.set(sid, r);
      }
    });

  let totalClientes = 0;
  cliLatest.forEach((ans) => {
    totalClientes += getClientCountCuts(ans).total;
  });

  const totalTiendas = dashboardStores.length;
  if ($("dashTotal")) $("dashTotal").textContent = formatNum(totalClientes);
  if ($("dashScope")) {
    const regionName = state.regions.find(
      (region) => String(region.id) === String(selectedRegionId)
    )?.name;
    $("dashScope").textContent = selectedStoreId
      ? `Tienda seleccionada · ${dashboardPeriodDays} días`
      : `${regionName || "Todas las regiones disponibles"} · ${totalTiendas} tiendas`;
  }

  const completeCount = cliLatest.size;
  if ($("statusComplete")) $("statusComplete").textContent = String(completeCount);
  if ($("statusPending")) $("statusPending").textContent = String(Math.max(0, totalTiendas - completeCount));
  if ($("statusDateCaption")) $("statusDateCaption").textContent = `Desde ${dashboardStartDate} hasta ${dashboardEndDate}`;
  if ($("dailyTableCaption")) $("dailyTableCaption").textContent = `Conteo más reciente por tienda en el período`;
  if ($("dashEyebrow")) {
    $("dashEyebrow").textContent = selectedRegionId
      ? `VISTA ${state.regions.find((region) => String(region.id) === String(selectedRegionId))?.name || "REGIONAL"} · ${totalTiendas} TIENDAS`
      : `VISTA NACIONAL · ${totalTiendas} TIENDAS`;
  }

  const dashboardTable = $("dashboardTable");
  if (dashboardTable) {
    dashboardTable.innerHTML = dashboardStores
      .map((store) => {
        const report = cliLatestRows.get(Number(store.id));
        const cuts = report ? getClientCountCuts(report.answers_json || {}) : null;
        const regionName = state.regions.find(
          (region) => String(region.id) === String(store.region_id)
        )?.name || "—";
        return `
          <tr>
            <td><strong>${store.name}</strong></td>
            <td>${regionName}</td>
            <td>${cuts ? formatNum(cuts.c12) : "—"}</td>
            <td>${cuts ? formatNum(cuts.c15) : "—"}</td>
            <td>${cuts ? formatNum(cuts.c18) : "—"}</td>
            <td>${cuts ? formatNum(cuts.c22) : "—"}</td>
            <td><strong>${cuts ? formatNum(cuts.total) : "—"}</strong></td>
            <td><span class="status-tag ${report ? "success" : ""}">${report ? "Reportado" : "Pendiente"}</span></td>
          </tr>`;
      })
      .join("") || '<tr><td colspan="8">No hay tiendas en este filtro.</td></tr>';
  }

  const cliRows = rows.filter((row) => row.template_id === idByCode["CLI-CNT"]);
  renderTrendChart(
    "dashboardChart",
    "dashboardChartLabels",
    null,
    getGroupedClientCounts(cliRows, "day"),
    205
  );
  if ($("dashChartCaption")) {
    $("dashChartCaption").textContent = selectedStoreId
      ? "Afluencia diaria de la tienda seleccionada"
      : "Afluencia diaria en las tiendas filtradas";
  }
  const regionCounts = new Map();
  for (const store of dashboardStores) {
    const regionId = String(store.region_id);
    const reportCount = cliLatest.has(Number(store.id)) ? 1 : 0;
    const item = regionCounts.get(regionId) || { stores: 0, reported: 0 };
    item.stores += 1;
    item.reported += reportCount;
    regionCounts.set(regionId, item);
  }
  const regionList = $("statusRegionList");
  if (regionList) {
    regionList.innerHTML = Array.from(regionCounts.entries())
      .map(([regionId, counts]) => {
        const regionName = state.regions.find(
          (region) => String(region.id) === regionId
        )?.name || `Región ${regionId}`;
        return `<div class="region-row"><span>${regionName}</span><strong>${counts.reported} / ${counts.stores}</strong></div>`;
      })
      .join("") || '<small>Sin tiendas en el filtro seleccionado.</small>';
  }

  // 2. Arqueos en visual
  const arqRows = rows.filter((r) => r.template_id === idByCode["ARQ-PMV"]);
  const arqOpen = arqRows.filter((r) => r.status === "abierto");

  if ($("dashArqOpen")) $("dashArqOpen").textContent = `${arqOpen.length}`;
  if ($("dashArqStatus")) {
    $("dashArqStatus").textContent = arqOpen.length === 0 ? "Visual al día" : `${arqOpen.length} en visual`;
  }

  // 3. Control final: Hurtos y Recuperación (HUR-REG + REC-FIN)
  const hurRows = rows.filter(
    (r) => r.template_id === idByCode["HUR-REG"] && visibleIds.has(Number(r.store_id))
  );
  const recRows = rows.filter(
    (r) => r.template_id === idByCode["REC-FIN"] && visibleIds.has(Number(r.store_id))
  );

  let totalCases = 0;
  let totalRecovered = 0;
  const casesByStore = new Map();
  const recoveryByStore = new Map();

  const extractHurtoMetrics = (ans = {}) => {
    let cases = 0;
    let recovered = 0;
    for (const [k, v] of Object.entries(ans)) {
      const kl = String(k).toLowerCase();
      const num = Number(v);
      if (Number.isNaN(num)) continue;
      if (kl.includes("recup") || kl.includes("monto") || kl.includes("usd") || kl.includes("bs") || kl.includes("total")) {
        recovered += num;
      } else if (kl.includes("caso") || kl.includes("cant") || kl.includes("art") || kl.includes("hurt")) {
        cases += num;
      }
    }
    if (cases === 0 && Object.keys(ans).length > 0) cases = 1;
    return { cases, recovered };
  };

  hurRows.forEach((r) => {
    const sid = Number(r.store_id);
    const { cases, recovered } = extractHurtoMetrics(r.answers_json || {});
    totalCases += cases;
    totalRecovered += recovered;
    casesByStore.set(sid, (casesByStore.get(sid) || 0) + cases);
    recoveryByStore.set(sid, (recoveryByStore.get(sid) || 0) + recovered);
  });

  recRows.forEach((r) => {
    const sid = Number(r.store_id);
    const ans = r.answers_json || {};
    const bs = Number(ans.monto_recuperado_bs ?? ans.recuperacion_bs ?? 0) || 0;
    const rate = Number(ans.tasa_bcv ?? state.bcvRate ?? 0) || 0;
    const recVal = Number(ans.monto_recuperado_usd ?? (rate > 0 ? bs / rate : bs)) || 0;
    totalRecovered += recVal;
    recoveryByStore.set(sid, (recoveryByStore.get(sid) || 0) + recVal);
  });

  const topCasesEntry = Array.from(casesByStore.entries()).sort((a, b) => b[1] - a[1])[0];
  const topRecEntry = Array.from(recoveryByStore.entries()).sort((a, b) => b[1] - a[1])[0];

  if ($("dashRecovered")) {
    $("dashRecovered").textContent = `$${totalRecovered.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if ($("dashTheftCases")) $("dashTheftCases").textContent = formatNum(totalCases);

  if ($("dashTopTheftStore")) {
    $("dashTopTheftStore").textContent = topCasesEntry
      ? storeMap.get(topCasesEntry[0]) || `Tienda ${topCasesEntry[0]}`
      : "—";
  }
  if ($("dashTopTheftCount")) {
    $("dashTopTheftCount").textContent = topCasesEntry
      ? `${formatNum(topCasesEntry[1])} casos en el período`
      : "Tienda con más casos en el período";
  }

  if ($("dashTopRecoveryStore")) {
    $("dashTopRecoveryStore").textContent = topRecEntry
      ? storeMap.get(topRecEntry[0]) || `Tienda ${topRecEntry[0]}`
      : "—";
  }
  if ($("dashTopRecoveryAmount")) {
    $("dashTopRecoveryAmount").textContent = topRecEntry
      ? `$${topRecEntry[1].toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} recuperados`
      : "Tienda con más recuperaciones en el período";
  }
};

window.refreshAfluencia = async () => {
  const fromDate = $("dateFrom")?.value || "";
  const toDate = $("dateTo")?.value || todayISO();
  if (fromDate && fromDate > toDate) {
    showToast("La fecha inicial no puede ser posterior a la fecha final.");
    return;
  }

  const regionId = $("regionFilter")?.value || "";
  const storeId = $("storeFilter")?.value || "";
  const selectedStores = getStoresForRegion(regionId).filter(
    (store) => !storeId || String(store.id) === storeId
  );
  const selectedStoreIds = new Set(selectedStores.map((store) => Number(store.id)));
  if ($("afluenciaTable")) {
    $("afluenciaTable").innerHTML = '<tr><td colspan="3">Cargando conteos…</td></tr>';
  }
  if ($("periodTotal")) $("periodTotal").textContent = "…";
  if ($("periodAverage")) $("periodAverage").textContent = "…";
  if ($("periodCoverage")) $("periodCoverage").textContent = "…";

  let reports = [];
  if (selectedStoreIds.size) {
    try {
      reports = await loadClientCountRows(fromDate, toDate);
    } catch (error) {
      console.error("Error cargando afluencia:", error);
      if ($("afluenciaTable")) {
        $("afluenciaTable").innerHTML =
          `<tr><td colspan="3">Error consultando conteos: ${esc(error.message || "Error desconocido")}</td></tr>`;
      }
      if ($("periodTotal")) $("periodTotal").textContent = "—";
      if ($("periodAverage")) $("periodAverage").textContent = "—";
      if ($("periodCoverage")) $("periodCoverage").textContent = "—";
      showToast("Error cargando afluencia: " + error.message);
      return;
    }
  }
  reports = reports.filter((report) => selectedStoreIds.has(Number(report.store_id)));

  const storeMap = new Map(selectedStores.map((store) => [Number(store.id), store.name]));
  const totalsByStore = new Map();
  const totalsByDate = new Map();
  const storesWithReports = new Set();
  const dailyTotals = new Map();
  let periodTotal = 0;

  for (const report of reports) {
    const cuts = getClientCountCuts(report.answers_json || {});
    const storeKey = Number(report.store_id);
    const date = new Date(report.submitted_at);
    const dateKey = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
    periodTotal += cuts.total;
    storesWithReports.add(storeKey);
    totalsByStore.set(storeKey, (totalsByStore.get(storeKey) || 0) + cuts.total);
    dailyTotals.set(dateKey, (dailyTotals.get(dateKey) || 0) + cuts.total);
    const storeByDateKey = `${dateKey}:${storeKey}`;
    totalsByDate.set(storeByDateKey, {
      date: dateKey,
      storeId: storeKey,
      value: (totalsByDate.get(storeByDateKey)?.value || 0) + cuts.total,
    });
  }

  if ($("periodTotal")) $("periodTotal").textContent = formatNum(periodTotal);
  if ($("periodAverage")) {
    const daysWithReports = dailyTotals.size;
    $("periodAverage").textContent = formatNum(
      daysWithReports ? Math.round(periodTotal / daysWithReports) : 0
    );
  }
  if ($("periodCoverage")) {
    $("periodCoverage").textContent = `${storesWithReports.size} / ${selectedStores.length}`;
  }
  if ($("periodCoverageHint")) {
    $("periodCoverageHint").textContent = selectedStoreIds.size
      ? "De la tienda seleccionada"
      : "De las tiendas filtradas";
  }

  const busiest = Array.from(totalsByStore.entries()).sort((left, right) => right[1] - left[1])[0];
  if ($("busiestStore")) {
    $("busiestStore").textContent = busiest ? storeMap.get(busiest[0]) || `Tienda ${busiest[0]}` : "—";
  }
  if ($("busiestCount")) {
    $("busiestCount").textContent = busiest
      ? `${formatNum(busiest[1])} clientes en el período`
      : "Sin reportes en el período";
  }

  const groupTitle = {
    day: "Total de clientes por día",
    week: "Total de clientes por semana",
    month: "Total de clientes por mes",
  }[state.afluenciaGroup] || "Total de clientes por día";
  if ($("afluenciaChartTitle")) $("afluenciaChartTitle").textContent = groupTitle;
  if ($("storeTableTitle")) {
    $("storeTableTitle").textContent = storeId ? "Tienda seleccionada" : "Por tienda";
  }
  if ($("storeTableSubtitle")) {
    $("storeTableSubtitle").textContent = fromDate
      ? `${fromDate} a ${toDate}`
      : `Hasta ${toDate}`;
  }

  renderTrendChart(
    "afluenciaChart",
    "afluenciaChartLabels",
    "afluenciaYAxis",
    getGroupedClientCounts(reports, state.afluenciaGroup),
    230
  );

  const table = $("afluenciaTable");
  if (table) {
    const tableRows = selectedStores
      .map((store) => ({
        name: store.name,
        total: totalsByStore.get(Number(store.id)) || 0,
        reported: storesWithReports.has(Number(store.id)),
      }))
      .sort((left, right) => right.total - left.total);
    table.innerHTML = reports.length
      ? tableRows
        .map((row) => `
        <tr>
          <td><strong>${row.name}</strong></td>
          <td>${formatNum(row.total)}</td>
          <td><span class="status-tag ${row.reported ? "success" : ""}">${row.reported ? "Reportado" : "Sin reporte"}</span></td>
        </tr>`)
        .join("")
      : '<tr><td colspan="3">Sin conteos de clientes para el rango seleccionado.</td></tr>';
  }

  state.afluenciaCsvRows = Array.from(totalsByDate.values())
    .sort((left, right) => left.date.localeCompare(right.date) || left.storeId - right.storeId)
    .map((row) => ({
      Fecha: row.date,
      Tienda: storeMap.get(row.storeId) || `Tienda ${row.storeId}`,
      Clientes: row.value,
    }));
};

let bootstrapping = false;

function stopIdleSessionTimers() {
  clearTimeout(state.idleWarningTimer);
  clearTimeout(state.idleLogoutTimer);
  state.idleWarningTimer = null;
  state.idleLogoutTimer = null;
}

function resetIdleSessionTimers() {
  if (!state.profile) return;
  stopIdleSessionTimers();
  $("idleWarningDialog")?.close();
  state.idleWarningTimer = setTimeout(() => {
    $("idleWarningDialog")?.showModal();
  }, Math.max(0, IDLE_TIMEOUT_MS - IDLE_WARNING_LEAD_MS));
  state.idleLogoutTimer = setTimeout(async () => {
    stopIdleSessionTimers();
    $("idleWarningDialog")?.close();
    const { error } = await sb.auth.signOut({ scope: "local" });
    if (error) console.error("No se pudo limpiar la sesión local al vencer la inactividad:", error);
    state.profile = null;
    state.user = null;
    $("loginError").textContent = "La sesión se cerró por inactividad.";
    showAuthScreen("login");
  }, IDLE_TIMEOUT_MS);
}

function initializeIdleSession() {
  if (!state.idleActivityListenerBound) {
    let lastPointerActivity = 0;
    const activity = (event) => {
      if (event.type === "pointermove" && Date.now() - lastPointerActivity < 5000) return;
      if (event.type === "pointermove") lastPointerActivity = Date.now();
      resetIdleSessionTimers();
    };
    ["pointerdown", "pointermove", "keydown", "scroll", "touchstart"].forEach((eventName) => {
      document.addEventListener(eventName, activity, { passive: true });
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) resetIdleSessionTimers();
    });
    state.idleActivityListenerBound = true;
  }
  resetIdleSessionTimers();
}

function showAuthScreen(screen) {
  $("loginForm").hidden = screen !== "login";
  $("registrationForm").hidden = screen !== "registration";
  $("mfaForm").hidden = screen !== "mfa";
  $("passwordChangeForm").hidden = screen !== "password-change";
  $("authOverlay")?.classList.remove("hidden");
}

async function requireLoginMfa(session) {
  if (!sb.auth.mfa?.listFactors || !sb.auth.mfa?.getAuthenticatorAssuranceLevel) return false;
  const { data: factors, error: factorError } = await sb.auth.mfa.listFactors();
  if (factorError) throw factorError;
  const totpFactor = (factors?.totp || []).find((factor) => factor.status === "verified");
  if (!totpFactor) return false;
  const { data: assurance, error: assuranceError } =
    await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assuranceError) throw assuranceError;
  if (assurance?.currentLevel === "aal2" || assurance?.nextLevel !== "aal2") return false;
  const { data: challenge, error: challengeError } = await sb.auth.mfa.challenge({
    factorId: totpFactor.id,
  });
  if (challengeError) throw challengeError;
  state.pendingMfaSession = session;
  state.pendingTotpFactorId = totpFactor.id;
  state.pendingMfaChallengeId = challenge.id;
  $("mfaError").textContent = "";
  showAuthScreen("mfa");
  $("loginTotpCode").focus();
  return true;
}

async function initializeAuthenticatedApp() {
  $("authOverlay")?.classList.add("hidden");
  applyRolePermissions();
  await loadCatalogs();
  initializeIdleSession();

  if (state.profile.role === "inspector") {
    await loadReceptionModule();
    return;
  }

  if (typeof window.initDynamicFormatsModule === "function") {
    await window.initDynamicFormatsModule();
  }

  await startUserPresenceHeartbeat();
  await Promise.all([
    loadUsers(),
    loadPendingRegistrationRequests(),
    loadFuelLogs(),
    loadScheduleModule(),
    loadControlFinalModule(),
    window.refreshDashboardIndicators(),
    window.refreshAfluencia(),
    loadStoreOperationNotifications(),
  ]);
  subscribeAlarms();
  subscribeStoreOperationEvents();
  subscribeStoreOperationNotifications();
  initNotificationPreferences();
  await loadNotificationCenter();
  subscribeUserNotifications();
  checkCountReminders();
  if (typeof window.refreshValijasModule === "function") {
    await window.refreshValijasModule();
  }
  if (typeof window.refreshArqueosModule === "function") {
    await window.refreshArqueosModule();
  }
  if (typeof window.refreshRondasModule === "function") {
    window.refreshRondasModule();
  }
}

async function bootstrapSession(session, skipMfa = false) {
  if (bootstrapping) return;
  bootstrapping = true;
  try {
    if (!session) {
      stopIdleSessionTimers();
      state.profile = null;
      state.user = null;
      if (state.presenceHeartbeatTimer) {
        clearInterval(state.presenceHeartbeatTimer);
        state.presenceHeartbeatTimer = null;
      }
      showAuthScreen("login");
      return;
    }

    state.user = session.user;
    const { data: profile, error } = await sb
      .from("profiles")
      .select("*")
      .eq("id", session.user.id)
      .maybeSingle();

    if (error || !profile || !profile.active) {
      console.error("Error de perfil:", error, profile);
      await sb.auth.signOut();
      if ($("loginError")) {
        $("loginError").textContent = error
          ? `Error consultando perfil: ${error.message}`
          : session.user?.user_metadata?.registration_pending
            ? "Tu solicitud está pendiente de aprobación por Administración."
            : "Perfil inactivo o sin permisos.";
      }
      showAuthScreen("login");
      return;
    }

    try {
      if (!skipMfa && await requireLoginMfa(session)) return;
    } catch (mfaError) {
      $("loginError").textContent = `No se pudo verificar el segundo factor: ${mfaError.message}`;
      await sb.auth.signOut();
      showAuthScreen("login");
      return;
    }
    state.profile = { ...profile, role: normalizeRole(profile.role) };
    if (state.profile.must_change_password) {
      $("passwordChangeError").textContent = "";
      showAuthScreen("password-change");
      return;
    }
    await initializeAuthenticatedApp();
  } finally {
    bootstrapping = false;
  }
}

function bindEvents() {
  initializePwa();
  bindPhotoGallery();
  const bindFormTabs = (attribute, panels, refreshFunction) => {
    const buttons = document.querySelectorAll(`[${attribute}]`);
    buttons.forEach((button) => {
      button.addEventListener("click", () => {
        const selectedTab = button.getAttribute(attribute);
        if (!selectedTab || !panels[selectedTab]) return;

        buttons.forEach((tabButton) => {
          const active = tabButton === button;
          tabButton.classList.toggle("active", active);
          tabButton.setAttribute("aria-pressed", String(active));
        });

        Object.entries(panels).forEach(([tabName, panelId]) => {
          const panel = $(panelId);
          if (panel) panel.style.display = tabName === selectedTab ? "" : "none";
        });

        const refresh = window[refreshFunction];
        if (typeof refresh === "function") refresh();
      });
    });
  };

  document.querySelectorAll("[data-reception-tab]").forEach((button) => {
    button.addEventListener("click", async () => {
      const tabName = button.dataset.receptionTab;
      if (!tabName) return;
      setReceptionTab(tabName);
      if (tabName !== "new") await loadReceptionModule();
    });
  });
  $("receptionRefreshBtn")?.addEventListener("click", loadReceptionModule);
  $("receptionApplyFilters")?.addEventListener("click", loadReceptionModule);
  $("receptionRegionFilter")?.addEventListener("change", () => {
    populateScopedStoreFilters("receptionRegionFilter", "receptionStoreFilter");
  });
  $("receptionForm")?.addEventListener("submit", submitReceptionMovement);
  if ($("receptionArrivalAt") && !$("receptionArrivalAt").value) {
    $("receptionArrivalAt").value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
      .toISOString().slice(0, 16);
  }
  $("receptionForm")?.querySelectorAll("input, select, textarea").forEach((field) => {
    field.addEventListener("input", updateReceptionFormValidity);
    field.addEventListener("change", updateReceptionFormValidity);
  });
  updateReceptionFormValidity();
  $("receptionQueueTable")?.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest("[data-reception-advance]");
    if (!button) return;
    advanceReceptionMovement(button.dataset.receptionAdvance, button.dataset.nextStage);
  });
  $("receptionExportBtn")?.addEventListener("click", exportReceptionCsv);

  bindFormTabs(
    "data-arqueo-tab",
    { recepcion: "arqueoTabRecepcion", visual: "arqueoTabVisual" },
    "refreshArqueosModule"
  );
  bindFormTabs(
    "data-valija-tab",
    { retiro: "valijaTabRetiro", entrega: "valijaTabEntrega" },
    "refreshValijasModule"
  );
  $("refreshArqueosBtn")?.addEventListener("click", window.refreshArqueosModule);
  $("refreshValijasBtn")?.addEventListener("click", window.refreshValijasModule);

  $("arqPendingSelect")?.addEventListener("change", () => {
    const record = state.arqueos.find(
      (item) => String(item.id) === String($("arqPendingSelect").value)
    );
    if (record) {
      $("arqCloseUsd").value = Number(record.received_usd).toFixed(2);
      $("arqCloseBs").value = Number(record.received_bs).toFixed(2);
    }
    updateArqueoVisualSummary();
  });
  ["arqCloseUsd", "arqCloseBs"].forEach((id) => {
    $(id)?.addEventListener("input", updateArqueoVisualSummary);
  });
  $("arqResultStatus")?.addEventListener("change", updateArqueoVisualSummary);
  ["arqInitBs", "arqCloseBs"].forEach((id) => $(id)?.addEventListener("input", updateArqueoUsdPreviews));
  updateArqueoUsdPreviews();
  $("valPendingSelect")?.addEventListener("change", () => {
    const record = state.valijas.find(
      (item) => String(item.id) === String($("valPendingSelect").value)
    );
    if (record) {
      $("valEntregaUsd").value = Number(record.retired_usd).toFixed(2);
      $("valEntregaBs").value = Number(record.retired_bs).toFixed(2);
    }
    updateValijaDeliverySummary();
  });
  ["valEntregaUsd", "valEntregaBs"].forEach((id) => {
    $(id)?.addEventListener("input", updateValijaDeliverySummary);
  });

  $("arqueoRecepcionForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const storeId = Number($("arqStore").value);
    const receivedUsd = Number($("arqInitUsd").value);
    const receivedBs = Number($("arqInitBs").value);
    if (!storeId || !Number.isFinite(receivedUsd) || receivedUsd < 0 ||
        !Number.isFinite(receivedBs) || receivedBs < 0) {
      return showToast("Selecciona una tienda e ingresa montos válidos.");
    }
    if (receivedBs > 0 && !(state.bcvRate > 0)) {
      return showToast("No se puede registrar un monto en bolívares sin una tasa BCV válida.");
    }

    const button = $("arqueoRecepcionForm").querySelector('[type="submit"]');
    if (button) button.disabled = true;
    try {
      let payload = {
        store_id: storeId,
        arqueo_number: $("arqNumero").value.trim(),
        payment_reference: $("arqRef").value.trim(),
        received_usd: receivedUsd,
        received_bs: receivedBs,
        received_exchange_rate: state.bcvRate > 0 ? state.bcvRate : null,
        received_usd_calculated: state.bcvRate > 0 ? Number((receivedBs / state.bcvRate).toFixed(2)) : null,
        opening_observation: $("arqObsOpen").value.trim() || null,
      };
      const { error } = await sb.from("cash_arqueos").insert(payload);
      if (error) throw error;
      $("arqueoRecepcionForm").reset();
      await window.refreshArqueosModule();
      showToast("Arqueo recibido y guardado como pendiente de visual.");
    } catch (error) {
      showToast("Error guardando el arqueo: " + error.message);
    } finally {
      if (button) button.disabled = false;
    }
  });

  $("arqueoVisualForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const id = $("arqPendingSelect").value;
    const visualUsd = Number($("arqCloseUsd").value);
    const visualBs = Number($("arqCloseBs").value);
    if (!id || !Number.isFinite(visualUsd) || visualUsd < 0 ||
        !Number.isFinite(visualBs) || visualBs < 0) {
      return showToast("Selecciona un arqueo pendiente e ingresa montos válidos.");
    }
    const record = state.arqueos.find((item) => String(item.id) === String(id));
    const rate = Number(state.bcvRate || record?.received_exchange_rate || 0);
    if (visualBs > 0 && !(rate > 0)) {
      return showToast("No se puede registrar un monto visual en bolívares sin una tasa BCV válida.");
    }
    updateArqueoVisualSummary();
    if ($("arqResultStatus").value !== $("arqResultStatus").dataset.calculatedStatus) {
      return showToast("El estatus debe coincidir con la diferencia calculada.");
    }

    const button = $("arqueoVisualForm").querySelector('[type="submit"]');
    if (button) button.disabled = true;
    try {
      const { data, error } = await sb
        .from("cash_arqueos")
        .update({
          visual_usd: visualUsd,
          visual_bs: visualBs,
          visual_exchange_rate: rate > 0 ? rate : null,
          visual_usd_calculated: rate > 0 ? Number((visualBs / rate).toFixed(2)) : null,
          invoice_number: $("arqInvoiceNumber").value.trim() || null,
          result_status: $("arqResultStatus").value,
          visual_observation: $("arqObsClose").value.trim() || null,
        })
        .eq("id", Number(id))
        .eq("status", "pending_visual")
        .select("id, status, result_status")
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        await window.refreshArqueosModule();
        return showToast("El arqueo ya fue revisado por otro usuario. Actualicé la lista.");
      }
      const sourceRecord = state.arqueos.find((record) => String(record.id) === String(id)) || {};
      const differenceStatus = arqueoStatusLabel({
        ...sourceRecord,
        status: data.status,
        result_status: data.result_status,
        visual_usd: visualUsd,
        visual_bs: visualBs,
      });
      $("arqueoVisualForm").reset();
      await window.refreshArqueosModule();
      showToast(data.status === "with_difference"
        ? `Visual guardado. Estatus: ${differenceStatus}.`
        : "Arqueo conciliado correctamente.");
    } catch (error) {
      showToast("Error guardando la visual: " + error.message);
    } finally {
      if (button) button.disabled = false;
    }
  });

  $("valijaRetiroForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const storeId = Number($("valStore").value);
    const retiredUsd = Number($("valRetiroUsd").value);
    const retiredBs = Number($("valRetiroBs").value);
    if (!storeId || !Number.isFinite(retiredUsd) || retiredUsd < 0 ||
        !Number.isFinite(retiredBs) || retiredBs < 0) {
      return showToast("Selecciona una tienda e ingresa montos válidos.");
    }

    const button = $("valijaRetiroForm").querySelector('[type="submit"]');
    if (button) button.disabled = true;
    try {
      const { error } = await sb.from("cash_valijas").insert({
        store_id: storeId,
        seal_number: $("valPrecinto").value.trim(),
        supervisor_name: $("valSupervisorSelect").value.trim(),
        retired_usd: retiredUsd,
        retired_bs: retiredBs,
        withdrawal_observation: $("valRetiroObs").value.trim() || null,
      });
      if (error) throw error;
      $("valijaRetiroForm").reset();
      await window.refreshValijasModule();
      showToast("Retiro de valija registrado. Estado: EN TRÁNSITO.");
    } catch (error) {
      showToast("Error guardando el retiro: " + error.message);
    } finally {
      if (button) button.disabled = false;
    }
  });

  $("valijaEntregaForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const id = $("valPendingSelect").value;
    const deliveredUsd = Number($("valEntregaUsd").value);
    const deliveredBs = Number($("valEntregaBs").value);
    if (!id || !Number.isFinite(deliveredUsd) || deliveredUsd < 0 ||
        !Number.isFinite(deliveredBs) || deliveredBs < 0) {
      return showToast("Selecciona una valija en tránsito e ingresa montos válidos.");
    }

    const button = $("valijaEntregaForm").querySelector('[type="submit"]');
    if (button) button.disabled = true;
    try {
      const { data, error } = await sb
        .from("cash_valijas")
        .update({
          delivered_usd: deliveredUsd,
          delivered_bs: deliveredBs,
          delivery_observation: $("valEntregaObs").value.trim() || null,
        })
        .eq("id", Number(id))
        .eq("status", "in_transit")
        .select("id, status")
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        await window.refreshValijasModule();
        return showToast("La valija ya fue recibida por otro usuario. Actualicé la lista.");
      }
      $("valijaEntregaForm").reset();
      await window.refreshValijasModule();
      showToast(data.status === "with_difference"
        ? "Entrega guardada. La valija quedó marcada CON DIFERENCIA."
        : "Entrega de valija confirmada.");
    } catch (error) {
      showToast("Error guardando la entrega: " + error.message);
    } finally {
      if (button) button.disabled = false;
    }
  });

  document.querySelectorAll(".nav-link").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchPage(btn.dataset.page, btn.dataset.template || "");
    });
  });
  document.querySelectorAll("[data-go]").forEach((btn) => {
    btn.addEventListener("click", () => switchPage(btn.dataset.go));
  });

  $("menuToggle")?.addEventListener("click", () => {
    const isExpanded = window.matchMedia("(max-width: 760px)").matches
      ? $("sidebar")?.classList.contains("open")
      : $("menuToggle")?.getAttribute("aria-expanded") === "true";
    setNavigationMenuOpen(!isExpanded);
  });
  $("sidebarClose")?.addEventListener("click", closeNavigationMenu);
  window.addEventListener("resize", () => {
    setNavigationMenuOpen(!window.matchMedia("(max-width: 760px)").matches);
  });
  setNavigationMenuOpen(!window.matchMedia("(max-width: 760px)").matches);

  $("loginForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if ($("loginError")) $("loginError").textContent = "";
    const username = $("loginUsername").value.trim().toLowerCase();
    const password = $("loginPassword").value;
    const email = username.includes("@") ? username : `${username}@rio.local`;

    const submitBtn = $("loginSubmit");
    if (submitBtn) submitBtn.disabled = true;
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (submitBtn) submitBtn.disabled = false;

    if (error) {
      if ($("loginError")) $("loginError").textContent = `Acceso denegado: ${error.message}`;
      return;
    }
    await bootstrapSession(data.session);
  });

  $("showRegistrationBtn")?.addEventListener("click", () => {
    $("registrationError").textContent = "";
    showAuthScreen("registration");
  });
  $("backToLoginBtn")?.addEventListener("click", () => showAuthScreen("login"));
  $("registrationForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = $("registrationSubmit");
    const errorEl = $("registrationError");
    errorEl.textContent = "";
    button.disabled = true;
    button.textContent = "Enviando...";
    try {
      const { data: sessionData } = await sb.auth.getSession();
      const response = await fetch(`${SUPABASE_URL}/functions/v1/register-pending-user`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": SUPABASE_ANON_KEY,
          "Authorization": `Bearer ${sessionData.session?.access_token || SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          username: $("registerUsername").value.trim(),
          full_name: $("registerFullName").value.trim(),
          identity_number: $("registerIdentity").value.trim(),
          phone_number: $("registerPhone").value.trim(),
          password: $("registerPassword").value,
        }),
      });
      const responseText = await response.text();
      let data = {};
      try {
        data = responseText ? JSON.parse(responseText) : {};
      } catch {
        data = { error: responseText };
      }
      if (!response.ok) {
        const detail = data?.error || data?.message || `HTTP ${response.status}`;
        throw new Error(detail);
      }
      showToast(data?.message || "Solicitud enviada para aprobación.");
      form.reset();
      showAuthScreen("login");
      $("loginError").textContent = "Solicitud pendiente de aprobación por Administración.";
    } catch (error) {
      console.error("Fallo en register-pending-user:", {
        message: error?.message,
        name: error?.name,
        cause: error?.cause,
      });
      const networkFailure = error instanceof TypeError;
      errorEl.textContent = networkFailure
        ? "No se pudo conectar con el servicio de registro. Verifica tu conexión y que la función Edge esté desplegada con el dominio en ALLOWED_ORIGINS."
        : `No se pudo enviar la solicitud: ${error.message}`;
    } finally {
      button.disabled = false;
      button.textContent = "Enviar solicitud";
    }
  });

  $("mfaForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = $("mfaSubmit");
    const errorEl = $("mfaError");
    const code = $("loginTotpCode").value.trim();
    if (!/^\d{6}$/.test(code) || !state.pendingTotpFactorId || !state.pendingMfaChallengeId) {
      errorEl.textContent = "Ingresa un código válido de 6 dígitos.";
      return;
    }
    button.disabled = true;
    try {
      const { data, error } = await sb.auth.mfa.verify({
        factorId: state.pendingTotpFactorId,
        challengeId: state.pendingMfaChallengeId,
        code,
      });
      if (error) throw error;
      state.pendingMfaSession = null;
      state.pendingTotpFactorId = null;
      state.pendingMfaChallengeId = null;
      await bootstrapSession(data.session, true);
    } catch (error) {
      errorEl.textContent = `Código no válido o vencido: ${error.message}`;
    } finally {
      button.disabled = false;
    }
  });

  $("securitySettingsBtn")?.addEventListener("click", async () => {
    $("securityStatus").textContent = "";
    $("totpEnrollPanel").hidden = true;
    $("securityDialog")?.showModal();
    try {
      const { data, error } = await sb.auth.mfa.listFactors();
      if (error) throw error;
      const hasVerifiedTotp = (data?.totp || []).some((factor) => factor.status === "verified");
      $("enrollTotpBtn").disabled = hasVerifiedTotp;
      $("enrollTotpBtn").textContent = hasVerifiedTotp
        ? "Autenticación en dos pasos activada"
        : "Configurar autenticación en dos pasos";
    } catch (error) {
      $("securityStatus").textContent = `No se pudo consultar la configuración TOTP: ${error.message}`;
    }
  });
  $("enrollTotpBtn")?.addEventListener("click", async () => {
    try {
      const { data, error } = await sb.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: `Rio Gestion ${state.profile?.username || "cuenta"}`,
      });
      if (error) throw error;
      state.pendingTotpFactorId = data.id;
      $("totpSecret").value = data.totp.secret;
      const qr = $("totpQrCode");
      qr.replaceChildren();
      const image = document.createElement("img");
      image.alt = "Código QR para configurar autenticación TOTP";
      image.src = data.totp.qr_code;
      qr.append(image);
      $("totpEnrollPanel").hidden = false;
      $("securityStatus").textContent = "Escanea el código QR y escribe el código actual para confirmar.";
    } catch (error) {
      $("securityStatus").textContent = `No se pudo iniciar TOTP: ${error.message}`;
    }
  });
  $("verifyTotpEnrollBtn")?.addEventListener("click", async () => {
    const code = $("totpEnrollCode").value.trim();
    if (!/^\d{6}$/.test(code) || !state.pendingTotpFactorId) {
      $("securityStatus").textContent = "Ingresa el código actual de 6 dígitos.";
      return;
    }
    try {
      const { data: challenge, error: challengeError } = await sb.auth.mfa.challenge({
        factorId: state.pendingTotpFactorId,
      });
      if (challengeError) throw challengeError;
      const { error } = await sb.auth.mfa.verify({
        factorId: state.pendingTotpFactorId,
        challengeId: challenge.id,
        code,
      });
      if (error) throw error;
      state.pendingTotpFactorId = null;
      $("totpEnrollPanel").hidden = true;
      $("totpSecret").value = "";
      $("securityStatus").textContent = "Autenticación en dos pasos activada.";
      $("enrollTotpBtn").disabled = true;
      $("enrollTotpBtn").textContent = "Autenticación en dos pasos activada";
    } catch (error) {
      $("securityStatus").textContent = `No se pudo verificar TOTP: ${error.message}`;
    }
  });
  $("securityDialog")?.addEventListener("close", async () => {
    $("totpSecret").value = "";
    $("totpQrCode").replaceChildren();
    $("totpEnrollPanel").hidden = true;
    if (state.pendingTotpFactorId) {
      try {
        const { error } = await sb.auth.mfa.unenroll({ factorId: state.pendingTotpFactorId });
        if (error) throw error;
      } catch (error) {
        console.error("No se pudo cancelar el factor TOTP pendiente:", error);
        showToast(`No se pudo retirar el factor TOTP pendiente: ${error.message}`);
      }
      state.pendingTotpFactorId = null;
    }
  });
  document.querySelectorAll("[data-close-dialog]").forEach((button) => {
    button.addEventListener("click", () => $(button.dataset.closeDialog)?.close());
  });
  $("keepSessionBtn")?.addEventListener("click", () => {
    resetIdleSessionTimers();
    $("idleWarningDialog")?.close();
  });
  $("idleLogoutBtn")?.addEventListener("click", async () => {
    stopIdleSessionTimers();
    $("idleWarningDialog")?.close();
    await sb.auth.signOut();
  });

  $("passwordChangeForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const password = $("firstLoginPassword").value;
    const confirmation = $("firstLoginPasswordConfirm").value;
    const errorEl = $("passwordChangeError");
    const submitBtn = $("passwordChangeSubmit");
    if (errorEl) errorEl.textContent = "";
    if (password !== confirmation) {
      if (errorEl) errorEl.textContent = "Las contraseñas no coinciden.";
      return;
    }
    if (submitBtn) submitBtn.disabled = true;
    try {
      await callManageUsers({
        action: "change_initial_password",
        new_password: password,
      });
    } catch (err) {
      if (errorEl) errorEl.textContent = `No se pudo cambiar la contraseña: ${err.message}`;
      if (submitBtn) submitBtn.disabled = false;
      return;
    }
    state.profile.must_change_password = false;
    $("passwordChangeForm").reset();
    if (submitBtn) submitBtn.disabled = false;
    try {
      await initializeAuthenticatedApp();
    } catch (err) {
      console.error("La contraseña se cambió, pero no se pudo cargar la aplicación:", err);
      showToast("Contraseña actualizada. No se pudo cargar el Resumen; recarga la página.");
    }
  });

  $("logoutBtn")?.addEventListener("click", async () => {
    stopIdleSessionTimers();
    stopAlarmUI();
    if (state.alarmChannel) sb.removeChannel(state.alarmChannel);
    if (state.operationEventChannel) sb.removeChannel(state.operationEventChannel);
    if (state.operationNotificationChannel) sb.removeChannel(state.operationNotificationChannel);
    if (state.presenceHeartbeatTimer) {
      clearInterval(state.presenceHeartbeatTimer);
      state.presenceHeartbeatTimer = null;
    }
    await sb.auth.signOut();
    location.reload();
  });

  $("alarmSoundBtn")?.addEventListener("click", () => {
    playBeep();
    showToast("Sonido de alarma habilitado.");
  });
  $("alarmDismissBtn")?.addEventListener("click", stopAlarmUI);
  $("alarmTriggerBtn")?.addEventListener("click", async () => {
    const { error } = await sb.from("alert_triggers").insert({
      title: "Alerta semanal de gasoil",
      message: `Disparada por ${getActorName()}. Reportar nivel disponible.`,
    });
    if (error) return showToast("Error al disparar alarma: " + error.message);
    showToast("Alarma enviada en tiempo real.");
  });

  $("fuelStore")?.addEventListener("change", updateFuelCapacityDisplay);
  $("fuelAvailable")?.addEventListener("input", updateFuelCapacityDisplay);

  $("saveCapacityBtn")?.addEventListener("click", async () => {
    const store = getSelectedFuelStore();
    if (!store) return;
    const internal_tank_l = Number($("capInternalInput").value || 0);
    const external_tank_l = Number($("capExternalInput").value || 0);
    const { error } = await sb.from("stores").update({ internal_tank_l, external_tank_l }).eq("id", store.id);
    if (error) return showToast("Error guardando capacidad: " + error.message);
    store.internal_tank_l = internal_tank_l;
    store.external_tank_l = external_tank_l;
    updateFuelCapacityDisplay();
    showToast("Capacidad actualizada.");
  });

  $("fuelForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const store = getSelectedFuelStore();
    if (!store) return;
    const available_liters = Number($("fuelAvailable").value || 0);
    const { error } = await sb.from("fuel_reports").insert({
      store_id: store.id,
      available_liters,
      reported_by: state.profile.id,
      report_date: todayISO(),
    });
    if (error) return showToast("Error guardando reporte: " + error.message);
    showToast("Reporte semanal de gasoil guardado.");
    $("fuelAvailable").value = "";
    updateFuelCapacityDisplay();
    loadFuelLogs();
  });

  $("refreshControlFinalBtn")?.addEventListener("click", async () => {
    await fetchBcvRate();
    await loadControlFinalModule();
  });
  $("cfBs")?.addEventListener("input", updateCfUsdPreview);
  $("cfRate")?.addEventListener("input", updateCfUsdPreview);

  $("controlFinalForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const storeId = Number($("cfStore")?.value || 0);
    if (!storeId) return showToast("Selecciona una tienda.");

    const bs = Number($("cfBs")?.value || 0);
    const rate = Number($("cfRate")?.value || state.bcvRate || 0);
    if (rate <= 0) return showToast("Indica una tasa BCV válida.");
    const usd = Number((bs / rate).toFixed(2));

    const { data: tpl, error: tplErr } = await sb
      .from("form_templates")
      .select("id")
      .eq("code", "REC-FIN")
      .maybeSingle();

    if (tplErr || !tpl?.id) {
      return showToast("No se encontró la plantilla REC-FIN en Supabase.");
    }

    const answers = {
      fecha: $("cfDate")?.value || todayISO(),
      monto_recuperado_bs: bs,
      tasa_bcv: rate,
      monto_recuperado_usd: usd,
      casos_recuperados: Number($("cfCases")?.value || 0),
      observacion: $("cfNotes")?.value?.trim() || "",
      factura: $("cfFactura")?.value?.trim() || "",
      desglose_productos:
        typeof window.getCfDesglose === "function" ? window.getCfDesglose() : [],
    };

    const { error } = await sb.from("form_submissions").insert({
      template_id: tpl.id,
      store_id: storeId,
      submitted_by: state.profile?.id || state.user?.id || null,
      status: "enviado",
      answers_json: answers,
    });

    if (error) return showToast("Error guardando control final: " + error.message);

    showToast("Control final guardado.");
    $("controlFinalForm").reset();
    if (typeof window.resetCfDesglose === "function") window.resetCfDesglose();
    if ($("cfDate")) $("cfDate").value = todayISO();
    if ($("cfBs")) $("cfBs").value = "0";
    if ($("cfCases")) $("cfCases").value = "1";
    if ($("cfRate") && state.bcvRate > 0) $("cfRate").value = state.bcvRate.toFixed(4);
    updateCfUsdPreview();
    await loadControlFinalModule();
    if (typeof window.refreshDashboardIndicators === "function") {
      await window.refreshDashboardIndicators();
    }
  });

  $("createUserForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      action: "create",
      username: $("newUsername").value.trim(),
      full_name: $("newFullName").value.trim(),
      phone_number: $("newPhoneNumber").value.trim() || null,
      password: $("newPassword").value,
      role: $("newRole").value,
      region_id: $("newRegion").value ? Number($("newRegion").value) : null,
      store_id: $("newStore").value ? Number($("newStore").value) : null,
    };

    try {
      await callManageUsers(payload);
      showToast(`Usuario ${payload.username} creado.`);
      $("createUserForm").reset();
      loadUsers();
    } catch (err) {
      showToast("Error: " + err.message);
    }
  });

  $("newRole")?.addEventListener("change", updateNewUserLocationFields);
  $("editUserSelect")?.addEventListener("change", () => populateEditUserForm());
  $("editUserRole")?.addEventListener("change", () => setEditUserLocationOptions());
  $("editUserRegion")?.addEventListener("change", () => setEditUserLocationOptions());

  $("editUserForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!isAdminRole()) {
      return showToast("Solo el administrador puede editar cuentas.");
    }

    const role = $("editUserRole").value;
    const needsRegion = ["coordinator", "supervisor", "operator", "inspector"].includes(role);
    const needsStore = ["supervisor", "operator", "inspector"].includes(role);
    const region_id = needsRegion && $("editUserRegion").value
      ? Number($("editUserRegion").value)
      : null;
    const store_id = needsStore ? Number($("editUserStore").value || 0) : null;
    if (needsRegion && !region_id) return showToast("Selecciona la región de la cuenta.");
    if (needsStore && !store_id) return showToast("Selecciona la tienda de la cuenta.");
    const currentUser = state.profiles.find(
      (profile) => profile.id === $("editUserSelect").value
    );
    if (
      currentUser &&
      (currentUser.role !== role ||
        String(currentUser.region_id || "") !== String(region_id || "") ||
        String(currentUser.store_id || "") !== String(store_id || "")) &&
      !window.confirm(`Vas a cambiar el rol o el alcance de ${currentUser.username}. ¿Continuar?`)
    ) {
      return;
    }

    try {
      await callManageUsers({
        action: "update",
        target_user_id: $("editUserSelect").value,
        full_name: $("editUserFullName").value.trim(),
        phone_number: $("editUserPhoneNumber").value.trim() || null,
        ui_color: $("editUserColor").value.trim() || null,
        role,
        region_id,
        store_id,
        active: $("editUserActive").value === "true",
      });
      showToast("Cuenta actualizada.");
      await loadUsers();
    } catch (err) {
      showToast("Error actualizando cuenta: " + err.message);
    }
  });

  $("storeEditSelect")?.addEventListener("change", populateStoreEditor);
  $("storeEditForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!isAdminRole()) {
      return showToast("Solo el administrador puede editar tiendas.");
    }

    const storeId = Number($("storeEditSelect").value || 0);
    const name = $("storeEditName").value.trim();
    const region_id = $("storeEditRegion").value || "";
    const internal_tank_l = Number($("storeEditInternal").value);
    const external_tank_l = Number($("storeEditExternal").value);
    if (!storeId || !name || !region_id) {
      return showToast("Selecciona la tienda, el nombre y la región.");
    }
    if (
      !Number.isFinite(internal_tank_l) ||
      internal_tank_l < 0 ||
      !Number.isFinite(external_tank_l) ||
      external_tank_l < 0
    ) {
      return showToast("Las capacidades deben ser números válidos de cero o más.");
    }
    const currentStore = state.visibleStores.find(
      (store) => Number(store.id) === storeId
    );
    if (
      currentStore &&
      String(currentStore.region_id) !== String(region_id) &&
      !window.confirm(
        `Cambiar la región de ${currentStore.name} modifica qué coordinadores pueden verla. ¿Continuar?`
      )
    ) {
      return;
    }

    const { data: updatedStore, error } = await sb
      .from("stores")
      .update({ name, region_id, internal_tank_l, external_tank_l })
      .eq("id", storeId)
      .select("id")
      .maybeSingle();
    if (error) return showToast("Error guardando tienda: " + error.message);
    if (!updatedStore) return showToast("No se pudo actualizar la tienda con tu sesión actual.");

    await loadCatalogs();
    await Promise.all([loadFuelLogs(), loadScheduleModule(), loadControlFinalModule()]);
    if (typeof window.refreshDashboardIndicators === "function") {
      await window.refreshDashboardIndicators();
    }
    if (typeof window.initDynamicFormatsModule === "function") {
      await window.initDynamicFormatsModule();
    }
    if (typeof window.refreshValijasModule === "function") await window.refreshValijasModule();
    if (typeof window.refreshArqueosModule === "function") await window.refreshArqueosModule();
    if (typeof window.refreshRondasModule === "function") await window.refreshRondasModule();
    showToast("Tienda actualizada.");
  });

  $("refreshScheduleBtn")?.addEventListener("click", loadScheduleModule);
  document.querySelectorAll("[data-schedule-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      const attendance = button.dataset.scheduleTab === "attendance";
      $("scheduleTemplatePanel").hidden = attendance;
      $("scheduleAttendancePanel").hidden = !attendance;
      document.querySelectorAll("[data-schedule-tab]").forEach((tab) => {
        const active = tab === button;
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-pressed", String(active));
      });
    });
  });
  $("scheduleViewDate")?.addEventListener("change", loadScheduleModule);
  $("attendanceTable")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-save-attendance]");
    if (button) saveScheduleAttendance(button);
  });
  $("adhocVisitForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const storeId = Number($("adhocVisitStore").value);
    const visitorName = $("adhocVisitorName").value.trim();
    const visitorPosition = $("adhocVisitorPosition").value.trim();
    const reason = $("adhocVisitReason").value.trim();
    if (!storeId || visitorName.length < 2 || visitorPosition.length < 2 || reason.length < 2) {
      return showToast("Completa visitante, cargo, tienda y motivo antes de registrar.");
    }
    const button = $("adhocVisitForm").querySelector('[type="submit"]');
    button.disabled = true;
    const { error } = await sb.rpc("register_ad_hoc_visit", {
      p_store_id: storeId,
      p_visitor_type: $("adhocVisitorType").value,
      p_visitor_name: visitorName,
      p_visitor_position: visitorPosition,
      p_reason: reason,
    });
    button.disabled = false;
    if (error) return showToast(`No se pudo registrar la llegada: ${error.message}`);
    $("adhocVisitForm").reset();
    showToast("Llegada registrada.");
    await loadAdHocVisits();
  });
  $("adhocVisitsTable")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-close-adhoc]");
    if (button) closeAdHocVisit(button);
  });
  $("adhocVisitsRefresh")?.addEventListener("click", loadAdHocVisits);
  $("dashboardApply")?.addEventListener("click", () => window.refreshDashboardIndicators());
  $("dashboardRegion")?.addEventListener("change", () => {
    populateStoreFilter("dashboardStore", "dashboardRegion");
    window.refreshDashboardIndicators();
  });
  $("dashboardStore")?.addEventListener("change", () => window.refreshDashboardIndicators());
  $("dashboardStoreEventsRefresh")?.addEventListener("click", () => {
    refreshDashboardStoreOperationEvents(getDashboardFilteredStores());
  });
  $("dashboardPeriod")?.addEventListener("change", () => window.refreshDashboardIndicators());
  $("dashboardDate")?.addEventListener("change", () => window.refreshDashboardIndicators());
  $("applyFilters")?.addEventListener("click", () => window.refreshAfluencia());
  $("regionFilter")?.addEventListener("change", () => {
    populateStoreFilter("storeFilter", "regionFilter");
    window.refreshAfluencia();
  });
  $("storeFilter")?.addEventListener("change", () => window.refreshAfluencia());
  $("historyRegion")?.addEventListener("change", () => {
    populateHistoryStoreFilter();
  });
  $("rondaRegion")?.addEventListener("change", () => {
    populateScopedStoreFilters("rondaRegion", "rondaStoreFilter");
  });
  $("rondaApplyFilters")?.addEventListener("click", loadRondasModule);
  $("rondaRefreshBtn")?.addEventListener("click", loadRondasModule);
  $("rondaExternaForm")?.addEventListener("submit", savePerimeterRound);
  $("rondaPhotos")?.addEventListener("change", () => {
    const preview = $("rondaPreviewGrid");
    if (!preview) return;
    preview.replaceChildren();
    Array.from($("rondaPhotos").files || []).forEach((file) => {
      const image = document.createElement("img");
      image.src = URL.createObjectURL(file);
      image.alt = file.name;
      image.style.cssText = "width:90px;height:72px;object-fit:cover;border-radius:7px;";
      image.onload = () => URL.revokeObjectURL(image.src);
      preview.append(image);
    });
  });
  $("storeOperationEventForm")?.addEventListener("submit", saveStoreOperationEvent);
  $("storeOperationRegion")?.addEventListener("change", () => {
    populateScopedStoreFilters("storeOperationRegion", "storeOperationStoreFilter");
  });
  $("storeOperationApply")?.addEventListener("click", loadStoreOperationEvents);
  $("refreshTemplatesBtn")?.addEventListener("click", () => {
    if (typeof window.initDynamicFormatsModule === "function") {
      window.initDynamicFormatsModule();
    }
  });
  $("storeOperationNotificationsMarkAll")?.addEventListener("click", async () => {
    const button = $("storeOperationNotificationsMarkAll");
    if (!button || !state.profile?.id) return;
    button.disabled = true;
    try {
      const { error } = await sb
        .from("store_operation_notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("recipient_profile_id", state.profile.id)
        .is("read_at", null);
      if (error) throw error;
      await loadStoreOperationNotifications();
    } catch (error) {
      showToast(`No se pudieron marcar los avisos como leídos: ${error.message || error}`);
      button.disabled = false;
    }
  });
  $("storeOperationNotificationsTable")?.addEventListener("click", async (event) => {
    const target = event.target instanceof Element
      ? event.target.closest("[data-read-store-operation-notification]")
      : null;
    if (!(target instanceof HTMLButtonElement) || !state.profile?.id) return;
    const notificationId = target.dataset.readStoreOperationNotification;
    if (!notificationId) return;
    target.disabled = true;
    try {
      const { error } = await sb
        .from("store_operation_notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", notificationId)
        .eq("recipient_profile_id", state.profile.id)
        .is("read_at", null);
      if (error) throw error;
      await loadStoreOperationNotifications();
    } catch (error) {
      showToast(`No se pudo marcar el aviso como leído: ${error.message || error}`);
      target.disabled = false;
    }
  });
  $("historyApplyBtn")?.addEventListener("click", loadHistoryModule);
  $("historyRefreshBtn")?.addEventListener("click", loadHistoryModule);
  $("historyExportBtn")?.addEventListener("click", () => {
    if (!state.historyRows.length) {
      return showToast("No hay registros filtrados para exportar.");
    }

    const columns = [
      ["Fecha", (row) => row.date],
      ["Módulo", (row) => row.module],
      ["Código", (row) => row.code],
      ["Región", (row) => row.region],
      ["Tienda", (row) => row.store],
      ["Registrado por", (row) => row.recordedBy || "No disponible"],
      ["Estado", (row) => row.status],
      ["Litros disponibles", (row) => row.liters],
      ["Detalle", (row) => row.detail],
    ];
    const csvCell = (value) => {
      let text = String(value ?? "");
      if (/^\s*[=+\-@]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const csv = [
      columns.map(([label]) => csvCell(label)).join(";"),
      ...state.historyRows.map((row) =>
        columns.map(([, getValue]) => csvCell(getValue(row))).join(";")
      ),
    ].join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    if (state.historyDownloadUrl) URL.revokeObjectURL(state.historyDownloadUrl);
    state.historyDownloadUrl = URL.createObjectURL(blob);
    const from = $("historyDateFrom")?.value || "inicio";
    const to = $("historyDateTo")?.value || "hoy";
    const filename = `historial-rio-${from}-${to}.csv`;
    const downloadLink = $("historyDownloadFallback");
    if (!downloadLink) {
      return showToast("No se encontró el enlace de descarga. Actualiza la página e inténtalo de nuevo.");
    }
    downloadLink.href = state.historyDownloadUrl;
    downloadLink.download = filename;
    downloadLink.hidden = false;
    $("historyDownloadFallbackWrap").hidden = false;
    downloadLink.click();
    $("historyStatus").textContent =
      `Se solicitó la descarga de ${state.historyRows.length.toLocaleString("es-VE")} registros. ` +
      "Si no comenzó automáticamente, pulsa el enlace de descarga que aparece debajo.";
    showToast("Archivo preparado para Excel.");
  });
  $("clearOperationalDataBtn")?.addEventListener("click", async () => {
    if (!isAdminRole()) {
      return showToast("Solo un administrador puede reiniciar los datos del piloto.");
    }
    $("pilotResetConfirmation").value = "";
    $("pilotResetConfirmBtn").disabled = true;
    $("pilotResetDialog").showModal();
  });
  $("pilotResetConfirmation")?.addEventListener("input", (event) => {
    $("pilotResetConfirmBtn").disabled = event.target.value !== "ACEPTAR";
  });
  $("pilotResetConfirmBtn")?.addEventListener("click", async (event) => {
    event.preventDefault();
    if (!isAdminRole() || $("pilotResetConfirmation").value !== "ACEPTAR") return;
    const button = $("clearOperationalDataBtn");
    if (button) button.disabled = true;
    try {
      const { data, error } = await sb.rpc("reset_pilot_data", { p_confirmation: "ACEPTAR" });
      if (error) throw error;
      const deletedCount = Number(data?.deleted_count || 0);
      $("pilotResetDialog").close();
      state.historyRows = [];
      renderHistoryRows([]);
      if ($("historyResultMeta")) $("historyResultMeta").textContent = "Limpieza completada";
      if ($("historyStatus")) {
        $("historyStatus").textContent =
          `Reinicio completado. Se eliminaron ${deletedCount.toLocaleString("es-VE")} registros de prueba.`;
      }
      $("historyExportBtn").disabled = true;
      $("historyDownloadFallbackWrap").hidden = true;
      if (state.historyDownloadUrl) {
        URL.revokeObjectURL(state.historyDownloadUrl);
        state.historyDownloadUrl = "";
      }

      await Promise.all([
        loadFuelLogs(),
        loadControlFinalModule(),
        window.refreshDashboardIndicators(),
        window.refreshAfluencia(),
        window.refreshArqueosModule?.(),
        window.refreshValijasModule?.(),
        loadReceptionModule(),
        loadRondasModule(),
        loadStoreOperationEvents(),
        loadStoreOperationNotifications(),
        loadNotificationCenter(),
      ]);
      if (typeof window.initDynamicFormatsModule === "function") {
        await window.initDynamicFormatsModule();
      }
      await Promise.all([loadOperationalArchives(), loadHistoryModule()]);
      showToast(`Reinicio completado: ${deletedCount.toLocaleString("es-VE")} registros eliminados.`);
    } catch (error) {
      showToast("Error reiniciando los datos: " + error.message);
    } finally {
      if (button) button.disabled = false;
    }
  });
  $("refreshOperationalArchivesBtn")?.addEventListener("click", loadOperationalArchives);
  $("operationalArchivesTable")?.addEventListener("click", async (event) => {
    const target = event.target instanceof Element
      ? event.target.closest("[data-verify-operational-archive]")
      : null;
    if (!(target instanceof HTMLButtonElement) || !isAdminRole()) return;

    const batchId = target.dataset.verifyOperationalArchive;
    if (!batchId) return;
    target.disabled = true;
    const previousText = target.textContent;
    target.textContent = "Verificando...";
    try {
      const result = await callManageUsers({
        action: "verify_operational_archive",
        batch_id: batchId,
      });
      const verification = result.verification;
      if (!verification?.ok) {
        throw new Error(verification?.error || "La prueba de restauración no pasó.");
      }
      const testedCount = Object.values(verification.tested || {}).reduce(
        (total, count) => total + Number(count || 0),
        0
      );
      target.textContent = "Verificada";
      showToast(
        `Copia compatible con la restauración: ${testedCount.toLocaleString("es-VE")} registros probados. No se modificaron datos.`
      );
    } catch (error) {
      target.textContent = previousText;
      target.disabled = false;
      showToast(`No se pudo verificar la copia: ${error.message || error}`);
    }
  });
  $("operationalArchivesTable")?.addEventListener("click", async (event) => {
    const target = event.target instanceof Element
      ? event.target.closest("[data-restore-operational-archive]")
      : null;
    if (!(target instanceof HTMLButtonElement) || !isAdminRole()) return;

    const batchId = target.dataset.restoreOperationalArchive;
    if (!batchId) return;
    if (
      !window.confirm(
        "Se añadirán de nuevo estos datos a los registros activos. " +
        "Si ya existe información nueva con valores únicos repetidos, la restauración podría fallar. ¿Continuar?"
      )
    ) {
      return;
    }
    const confirmation = window.prompt('Escribe "RESTAURAR REGISTROS" para confirmar:');
    if (confirmation?.trim() !== "RESTAURAR REGISTROS") {
      return showToast("Restauración cancelada.");
    }

    target.disabled = true;
    try {
      const result = await callManageUsers({
        action: "restore_operational_archive",
        batch_id: batchId,
      });
      const restored = result.restored || {};
      const restoredCount = Object.values(restored).reduce(
        (total, count) => total + Number(count || 0),
        0
      );
      await Promise.all([
        loadFuelLogs(),
        loadControlFinalModule(),
        window.refreshDashboardIndicators(),
        window.refreshAfluencia(),
        loadRondasModule(),
        loadStoreOperationEvents(),
        loadStoreOperationNotifications(),
      ]);
      if (typeof window.initDynamicFormatsModule === "function") {
        await window.initDynamicFormatsModule();
      }
      await Promise.all([loadHistoryModule(), loadOperationalArchives()]);
      showToast(`Se restauraron ${restoredCount.toLocaleString("es-VE")} registros.`);
    } catch (error) {
      showToast("Error al restaurar el archivo: " + error.message);
      target.disabled = false;
    }
  });
  document.querySelectorAll(".group-tab[data-group]").forEach((button) => {
    button.addEventListener("click", () => {
      state.afluenciaGroup = button.dataset.group;
      document.querySelectorAll(".group-tab[data-group]").forEach((tab) => {
        tab.classList.toggle("selected", tab === button);
      });
      window.refreshAfluencia();
    });
  });
  $("exportCsv")?.addEventListener("click", () => {
    const rows = state.afluenciaCsvRows;
    if (!rows.length) return showToast("No hay datos para exportar con los filtros actuales.");
    const columns = ["Fecha", "Tienda", "Clientes"];
    const csvCell = (value) => {
      let text = String(value ?? "");
      if (/^[=+\-@]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const csv = [
      columns.map(csvCell).join(","),
      ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(",")),
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `afluencia-${todayISO()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  });
  $("scheduleRegionFilter")?.addEventListener("change", () => {
    populateStoreFilter("scheduleStoreFilter", "scheduleRegionFilter");
    renderScheduleTable();
  });
  $("newRegion")?.addEventListener("change", () => {
    updateNewUserLocationFields();
  });
  $("scheduleStoreFilter")?.addEventListener("change", renderScheduleTable);

  $("scheduleStaffForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!canEditSchedule()) return showToast("Sin permiso para agregar personal.");
    const full_name = $("staffFullName")?.value.trim();
    const store_id = Number($("staffStoreSelect")?.value || 0);
    const rawPos = $("staffPositionSelect")?.value || "";
    const position_id = rawPos && !String(rawPos).startsWith("def-") ? Number(rawPos) : null;
    if (!full_name || !store_id) return;

    const { data: createdStaff, error } = await sb
      .from("schedule_staff")
      .insert({ full_name, store_id, position_id, active: true })
      .select("id")
      .single();
    if (error) return showToast("Error agregando persona: " + error.message);

    showToast(`${full_name} agregado al personal.`);
    $("staffFullName").value = "";
    await loadScheduleModule();
  });

  if ($("dashboardDate")) $("dashboardDate").value = todayISO();
  if ($("dateTo")) $("dateTo").value = todayISO();
  if ($("dateFrom")) {
    const from = new Date();
    from.setDate(from.getDate() - 6);
    $("dateFrom").value = [
      from.getFullYear(),
      String(from.getMonth() + 1).padStart(2, "0"),
      String(from.getDate()).padStart(2, "0"),
    ].join("-");
  }
  if ($("scheduleViewDate")) $("scheduleViewDate").value = todayISO();
  if ($("cfDate")) $("cfDate").value = todayISO();
  if ($("cfRate") && state.bcvRate > 0) $("cfRate").value = state.bcvRate.toFixed(4);
  updateCfUsdPreview();
}

/* === MÓDULO DINÁMICO: FORMATOS OPERATIVOS (SUPABASE) === */
(() => {
  const TARGET_CODES = ["CLI-CNT", "HUR-REG", "CON-REG"];
  let templatesCache = [];
  let activeCode = "CLI-CNT";
  let storesCache = [];
  let summaryColumnCount = 7;

  function setStatusNotice(msg, isError = false) {
    if (!isError && msg.startsWith("Conectado ·")) {
      document.getElementById("dynStatusNotice")?.remove();
      return;
    }
    const metaEl = document.getElementById("activeTemplateMeta");
    let notice = document.getElementById("dynStatusNotice");
    if (!notice && metaEl && metaEl.parentElement) {
      notice = document.createElement("div");
      notice.id = "dynStatusNotice";
      notice.style.cssText = "margin-top:6px;padding:8px 10px;border-radius:8px;font-size:12px;";
      metaEl.parentElement.appendChild(notice);
    }
    if (notice) {
      notice.style.background = isError ? "#fdecec" : "var(--mint)";
      notice.style.color = isError ? "#991b1b" : "var(--deep)";
      notice.textContent = msg;
    }
  }

  function parseSchema(schemaJson) {
    if (Array.isArray(schemaJson)) return schemaJson;
    if (typeof schemaJson === "string") {
      try {
        const parsed = JSON.parse(schemaJson);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [];
  }

  function isMidnightOptionalField(tplCode, field, index, totalFields) {
    if (tplCode !== "CLI-CNT") return false;
    const text = `${field?.key || ""} ${field?.label || ""}`.toLowerCase();
    return (
      text.includes("00:00") ||
      text.includes("24:00") ||
      text.includes("medianoche") ||
      text.includes("midnight") ||
      text.includes("corte_00") ||
      text.includes("cierre_00") ||
      (field?.type === "number" && index === totalFields - 1)
    );
  }

  function getMilitaryLabel(tplCode, field, index, totalFields) {
    const raw = (field?.label || field?.key || "").toUpperCase();
    if (tplCode !== "CLI-CNT") return raw;

    const text = `${field?.key || ""} ${field?.label || ""}`.toLowerCase();
    if (text.includes("12:00") || (field?.type === "number" && index === 0)) {
      return "CORTE 12:00 (MEDIODÍA)";
    }
    if (text.includes("03:00") || text.includes("15:00") || text.includes("3:00") || (field?.type === "number" && index === 1)) {
      return "CORTE 15:00";
    }
    if (text.includes("06:00") || text.includes("18:00") || text.includes("6:00") || (field?.type === "number" && index === 2)) {
      return "CORTE 18:00";
    }
    if (text.includes("10:00") || text.includes("22:00") || (field?.type === "number" && index === 3)) {
      return "CORTE 22:00";
    }
    if (isMidnightOptionalField(tplCode, field, index, totalFields)) {
      return "CORTE 00:00 (SOLO TIENDAS CIERRE TARDÍO · 0 SI NO APLICA)";
    }
    return raw;
  }

  function applyFormatMeta(tpl) {
    const metaCfg = FORMAT_META[tpl.code] || {};
    const eyebrowEl = document.getElementById("activeTemplateEyebrow");
    const titleEl = document.getElementById("activeTemplateTitle");
    const metaEl = document.getElementById("activeTemplateMeta");
    const summaryTitleEl = document.getElementById("summaryPanelTitle");

    if (eyebrowEl) eyebrowEl.textContent = metaCfg.eyebrow || "FORMULARIOS OPERATIVOS · SUPABASE";
    if (titleEl) titleEl.textContent = metaCfg.title || tpl.name || tpl.code;
    if (metaEl) metaEl.textContent = metaCfg.subtitle || `Código: ${tpl.code} · Categoría: ${tpl.category || "Operativo"}`;
    if (summaryTitleEl) summaryTitleEl.textContent = metaCfg.summaryTitle || "Resumen por tienda";
  }

  function renderFields(tpl) {
    const container = document.getElementById("dynamicFormFields");
    if (!container || !tpl) return;

    applyFormatMeta(tpl);
    const consumptionTabs = $("consumptionSubtabs");
    if (consumptionTabs) {
      consumptionTabs.hidden = tpl.code !== "CON-REG";
      consumptionTabs.querySelectorAll("[data-consumption-tab]").forEach((button) => {
        const active = button.dataset.consumptionTab === state.consumptionSubmode;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      });
    }

    const schemaFields = parseSchema(tpl.schema_json);
    const consumptionBreakage = tpl.code === "CON-REG" && state.consumptionSubmode === "breakage";
    const fields = tpl.code === "CLI-CNT"
      ? schemaFields.filter((field, index) => !isMidnightOptionalField(tpl.code, field, index, schemaFields.length)).slice(0, 4)
      : tpl.code === "CON-REG"
        ? schemaFields.filter((field) => {
          const text = `${field.key || ""} ${field.label || ""}`.toLowerCase();
          if (/gerente|gerencia/.test(text)) return false;
        if (/involucrad/.test(text)) return false;
          if (consumptionBreakage) return false;
          return !/averiad|rotur/.test(text);
        })
      : tpl.code === "HUR-REG"
        ? schemaFields.filter((field) => {
          const text = `${field.key || ""} ${field.label || ""}`.toLowerCase();
          return !/involucrad.*desvi|desvi.*involucrad|indicador.*desviaci/.test(text);
        })
        : schemaFields;
    if (!fields.length && !consumptionBreakage) {
      container.innerHTML = '<p style="font-size:13px;color:#556b72;">Este formato no tiene campos configurados.</p>';
      return;
    }

    container.innerHTML = fields
      .map((f, idx) => {
        const fieldText = `${f.key || ""} ${f.label || ""}`.toLowerCase();
        if (tpl.code === "HUR-REG" && /estatus|status/.test(fieldText)) return "";
        const isCountBlock = tpl.code === "CLI-CNT";
        const selectedCountBlock = Number($("countBlockSelect")?.value || 0);
        const req = !isCountBlock || idx === selectedCountBlock ? "required" : "";
        const wideField = /observ|coment|detalle|descrip/i.test(`${f.key} ${f.label || ""}`);
        const fieldClass = `field-label${wideField ? " dynamic-field-wide" : ""}`;
        const defVal =
          f.default !== undefined && f.default !== null
            ? `value="${f.default}"`
            : "";
        const step = f.type === "number" ? 'step="any"' : "";
        const inputType = f.type === "time" ? "time" : f.type === "number" ? "number" : "text";
        const labelText = getMilitaryLabel(tpl.code, f, idx, fields.length);
        const countAttr = isCountBlock ? ` data-count-block-field="${idx}"` : "";
        const countStyle = isCountBlock && idx !== selectedCountBlock ? " hidden" : "";
        const isInvolvementField = tpl.code === "HUR-REG" && /involucrad|perfil.*vincul|clasificaci.*implicad/.test(fieldText);

        if (f.type === "select" || isInvolvementField) {
          const opts = isInvolvementField ? ["Colaborador", "Externo"] : Array.isArray(f.options) && f.options.length
            ? f.options
            : ["Retiro Parcial", "Cierre Valija"];
          return `
            <label class="${fieldClass}"${countAttr}${countStyle}>
              <span>${isInvolvementField ? "PERFIL DE VINCULACIÓN" : (f.label || f.key).toUpperCase()}</span>
              <select name="${f.key}" required>
                ${opts.map((o) => `<option value="${o}">${o}</option>`).join("")}
              </select>
            </label>`;
        }
        return `
          <label class="${fieldClass}"${countAttr}${countStyle}>
            <span>${labelText}</span>
            <input type="${inputType}" name="${f.key}" ${req} ${defVal} ${step} />
          </label>`;
      })
      .join("");
    const countControls = $("countBlockControls");
    if (countControls) countControls.hidden = tpl.code !== "CLI-CNT";
    if (tpl.code === "CLI-CNT") {
      const selectedBlock = Number($("countBlockSelect")?.value || 0);
      container.querySelectorAll("[data-count-block-field]").forEach((field) => {
        const inactive = Number(field.dataset.countBlockField) !== selectedBlock;
        field.hidden = inactive;
        field.querySelector("input,select,textarea")?.toggleAttribute("disabled", inactive);
      });
      if ($("countBlockHint")) $("countBlockHint").textContent = `Registra únicamente el tramo ${selectedBlock + 1}; puedes volver luego para completar los demás.`;
    }
    if (tpl.code === "HUR-REG" && !fields.some((field) => /involucrad|perfil.*vincul|clasificaci.*implicad/i.test(`${field.key || ""} ${field.label || ""}`))) {
      container.insertAdjacentHTML("afterbegin", `
        <label class="field-label">
          <span>PERFIL DE VINCULACIÓN</span>
          <select name="hur_perfil_vinculacion" required>
            <option value="Colaborador">Colaborador</option>
            <option value="Externo">Externo</option>
          </select>
        </label>`);
    }
    if (tpl.code === "CON-REG" && !consumptionBreakage) {
      const fieldNames = fields.map((field) => `${field.key || ""} ${field.label || ""}`.toLowerCase()).join(" ");
      const missingMainFields = [
        !/producto/.test(fieldNames) ? '<label class="field-label">PRODUCTO<input name="consumo_producto" required maxlength="160" /></label>' : "",
        !/cantid|quantity/.test(fieldNames) ? '<label class="field-label">CANTIDAD<input name="consumo_cantidad" type="number" min="1" step="1" required /></label>' : "",
        !/factura/.test(fieldNames) ? '<label class="field-label">NÚMERO DE FACTURA<input name="consumo_numero_factura" required maxlength="100" /></label>' : "",
        !/colaborador/.test(fieldNames) ? '<label class="field-label">NOMBRE DEL COLABORADOR<input name="consumo_colaborador" required maxlength="160" /></label>' : "",
      ].join("");
      if (missingMainFields) container.insertAdjacentHTML("beforeend", missingMainFields);
    }
    const extraHtml = tpl.code === "CON-REG" && !consumptionBreakage
      ? ""
      : EXTRA_FIELDS_HTML[tpl.code];
    if (extraHtml) {
      container.insertAdjacentHTML(
        "beforeend",
        `<div class="dynamic-extra-fields" style="grid-column:1/-1">${extraHtml}</div>`
      );
    }
    fillDynamicActorFields(fields, container);
  }

  // Campos adicionales de HUR-REG / CON-REG. Llevan atributo name para guardarse
  // en answers_json (prefijo hur_/con_ para no chocar con claves del schema).
  // Las fotos NO llevan name: solo se previsualizan, no se suben (sin bucket definido).
  const EXTRA_FIELDS_HTML = {
    "HUR-REG": `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-top:12px">
        <label class="field-label">¿INVOLUCRADO REINCIDENTE?<select id="hurReincidente" name="hur_reincidente"><option value="no">No</option><option value="si">Sí</option></select></label>
      </div>
      <label class="field-label" style="margin-top:10px">FOTO DEL INVOLUCRADO<input type="file" id="hurFotoInvolucrado" accept="image/*" capture="environment" data-foto-preview="hurFotoPreview" /><div class="foto-preview-grid" id="hurFotoPreview"></div></label>
      <label class="field-label" style="margin-top:8px">OBSERVACIÓN DETALLADA<textarea id="hurObservacion" name="hur_observacion_detallada" rows="3"></textarea></label>
      <label class="field-label" style="margin-top:8px">REPORTE DEL SUPERVISOR (PRUEBA)<textarea id="hurReporteSupervisor" name="hur_reporte_supervisor" rows="2"></textarea></label>
      `,
    "CON-REG": `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-top:12px">
        <label class="field-label">¿PRODUCTO REINCIDENTE?<select id="conReincidente" name="con_reincidente"><option value="no">No</option><option value="si">Sí</option></select></label>
        <label class="field-label">PRODUCTO AVERIADO<input type="text" id="conProductoAveria" name="con_producto_averiado" maxlength="160" required /></label>
        <label class="field-label">CANTIDAD AVERIADA<input type="number" id="conCantAveria" name="con_cantidad_averiada" min="1" step="1" required /></label>
        <label class="field-label">CAUSA DE AVERÍA<select id="conCausa" name="con_causa_averia" required><option value="">Selecciona...</option><option value="negligencia">Negligencia</option><option value="accidente">Accidente</option><option value="mala_maniobra">Mala maniobra</option></select></label>
      </div>
      <label class="field-label" style="margin-top:10px">FOTO DEL PRODUCTO AVERIADO<input type="file" id="conFotoAveria" accept="image/*" capture="environment" data-foto-preview="conFotoPreview" /><div class="foto-preview-grid" id="conFotoPreview"></div></label>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-top:10px">
        <label class="field-label"># AFECTADO<input type="text" id="conNumAfectado" name="con_numero_afectado" maxlength="30" /></label>
        <label class="field-label"># AJUSTE O FACTURA<input type="text" id="conNumAjuste" name="con_numero_ajuste_factura" maxlength="30" /></label>
      </div>`,
  };

  function fillDynamicActorFields(fields, container) {
    const actorFieldPattern =
      /operador|registrad[oa].*por|nombre.*(usuario|operador)|usuario.*(nombre|operador)/i;
    fields.forEach((field) => {
      if (!actorFieldPattern.test(`${field.key || ""} ${field.label || ""}`)) return;
      const control = Array.from(container.querySelectorAll("input, textarea"))
        .find((element) => element.name === field.key);
      if (!control) return;
      control.value = getActorName();
      control.readOnly = true;
      control.title = "Se completa automáticamente con el usuario conectado.";
    });
  }

  async function loadStoresSelect() {
    const sel = document.getElementById("dynStoreSelect");
    if (!sel) return;

    storesCache = [...state.visibleStores];

    sel.innerHTML =
      '<option value="">Selecciona una tienda...</option>' +
      storesCache
        .map((s) => `<option value="${s.id}" data-region="${s.region_id ?? ""}">${s.name}</option>`)
        .join("");
  }

  async function loadClientCountsByStore() {
    const tbody = document.getElementById("cliStoreSummaryTable");
    const meta = document.getElementById("cliSummaryMeta");
    const headerRow = document.getElementById("dynamicSummaryHeaderRow");
    if (!tbody) return;

    const tpl = templatesCache.find((t) => t.code === activeCode) || templatesCache.find((t) => t.code === "CLI-CNT");
    const setSummaryColumns = (labels) => {
      summaryColumnCount = labels.length;
      if (headerRow) {
        headerRow.replaceChildren();
        labels.forEach((label) => {
          const th = document.createElement("th");
          th.textContent = label;
          headerRow.append(th);
        });
      }
    };
    const setIndicators = (definitions) => {
      definitions.forEach(([label, value, hint], index) => {
        const position = index + 1;
        const labelEl = document.getElementById(`dynamicMetricLabel${position}`);
        const valueEl = document.getElementById(`dynamicMetricValue${position}`);
        const hintEl = document.getElementById(`dynamicMetricHint${position}`);
        if (labelEl) labelEl.textContent = label;
        if (valueEl) valueEl.textContent = value;
        if (hintEl) hintEl.textContent = hint;
      });
    };
    setEmptyTableRow(tbody, "Cargando conteos de clientes…", 6);
    setIndicators([
      ["CLIENTES CONTADOS", "…", "Consultando registros"],
      ["TIENDAS CON CONTEO", "…", "Consultando alcance"],
      ["PROMEDIO POR TIENDA", "…", "Consultando registros"],
    ]);
    if (!tpl) {
      setSummaryColumns(["Tienda", "Detalle"]);
      setEmptyTableRow(tbody, "Plantilla no disponible.", summaryColumnCount);
      setIndicators([
        ["FORMATO", "—", "No se encontró una plantilla activa"],
        ["TIENDAS", "—", "Datos no disponibles"],
        ["ÚLTIMO REGISTRO", "—", "Datos no disponibles"],
      ]);
      return;
    }
    if (tpl.code === "CLI-CNT") {
      setSummaryColumns(["Tienda", "Tramo 1", "Tramo 2", "Tramo 3", "Tramo 4", "Total"]);
      if (meta) meta.textContent = "Último conteo registrado por tienda.";
    } else if (tpl.code === "HUR-REG") {
      setSummaryColumns(["Tienda", "Casos reportados", "Último caso", "Evidencia"]);
      if (meta) meta.textContent = "Casos de hurto registrados por tienda.";
    } else {
      setSummaryColumns(["Tienda", "Consumos registrados", "Último consumo", "Evidencia"]);
      if (meta) meta.textContent = "Reportes de consumo registrados por tienda.";
    }
    if (!storesCache.length) {
      setEmptyTableRow(tbody, "No hay tiendas en tu alcance.", summaryColumnCount);
      const noStoreMetrics = {
        "CLI-CNT": [
          ["CLIENTES CONTADOS", "0", "Sin tiendas disponibles"],
          ["TIENDAS CON CONTEO", "0", "En tu alcance"],
          ["PROMEDIO POR TIENDA", "0", "Sin conteos disponibles"],
        ],
        "HUR-REG": [
          ["CASOS REGISTRADOS", "0", "Sin tiendas disponibles"],
          ["TIENDAS AFECTADAS", "0", "En tu alcance"],
          ["ÚLTIMO CASO", "—", "Sin casos reportados"],
        ],
        "CON-REG": [
          ["CONSUMOS REGISTRADOS", "0", "Sin tiendas disponibles"],
          ["TIENDAS CON CONSUMO", "0", "En tu alcance"],
          ["ÚLTIMO CONSUMO", "—", "Sin consumos reportados"],
        ],
      };
      setIndicators(noStoreMetrics[tpl.code]);
      return;
    }

    const { data, error } = await sb
      .from("form_submissions")
      .select("store_id, answers_json, submitted_at")
      .eq("template_id", tpl.id)
      .in("store_id", storesCache.map((store) => store.id))
      .order("submitted_at", { ascending: false })
      .limit(1000);

    if (error) {
      setEmptyTableRow(tbody, `Error: ${error.message}`, summaryColumnCount);
      setIndicators([
        ["REGISTROS", "—", "No se pudo consultar"],
        ["TIENDAS", "—", "No se pudo consultar"],
        ["ÚLTIMO REGISTRO", "—", "No se pudo consultar"],
      ]);
      return;
    }

    const storeMap = new Map((storesCache || []).map((s) => [Number(s.id), s.name]));
    const getCortes = (a) => {
      return getClientCountCuts(a);
    };

    const submissions = data || [];
    const reportsByStore = new Map();
    submissions.forEach((record) => {
      const storeId = Number(record.store_id);
      const current = reportsByStore.get(storeId) || {
        count: 0,
        latest: record,
        latestAnswers: record.answers_json || {},
      };
      current.count++;
      reportsByStore.set(storeId, current);
    });
    if (["HUR-REG", "CON-REG"].includes(tpl.code)) {
      const photoKey = tpl.code === "HUR-REG" ? "hur_fotos" : "con_fotos";
      const latestRows = [...reportsByStore.values()];
      const buckets = new Map();
      latestRows.forEach((storeData) => {
        const refs = storeData.latestAnswers?.[photoKey];
        if (!Array.isArray(refs)) return;
        refs.forEach((ref) => {
          if (!ref?.bucket || !ref?.path) return;
          if (!buckets.has(ref.bucket)) buckets.set(ref.bucket, new Set());
          buckets.get(ref.bucket).add(ref.path);
        });
      });
      const signedByRef = new Map();
      await Promise.all([...buckets.entries()].map(async ([bucket, pathSet]) => {
        const paths = [...pathSet];
        const { data: signed, error: signedError } = await sb.storage.from(bucket).createSignedUrls(paths, 3600);
        if (signedError) {
          console.error(`No se pudieron firmar evidencias de ${tpl.code}:`, signedError);
          return;
        }
        (signed || []).forEach((item) => {
          if (item.path && item.signedUrl) signedByRef.set(`${bucket}:${item.path}`, item.signedUrl);
        });
      }));
      latestRows.forEach((storeData) => {
        const refs = storeData.latestAnswers?.[photoKey] || [];
        storeData.galleryButton = registerPhotoGallery(refs.map((ref, index) => ({
          url: signedByRef.get(`${ref.bucket}:${ref.path}`),
          filename: `evidencia_${safeFilename(storeData.latestAnswers?.folio || tpl.code)}_${safeFilename(storeData.latest.submitted_at)}_${index + 1}.jpg`,
          alt: `${tpl.name || tpl.code} · foto ${index + 1}`,
        })), {
          store: storeMap.get(Number(storeData.latest.store_id)) || `Tienda ${storeData.latest.store_id}`,
          date: formatCashDate(storeData.latest.submitted_at),
          reference: storeData.latestAnswers?.folio || tpl.code,
        });
      });
    }
    const reportCount = submissions.length;
    const affectedStoreCount = reportsByStore.size;
    const lastDate = submissions[0]?.submitted_at
      ? new Date(submissions[0].submitted_at)
      : null;
    const lastDateText = lastDate
      ? lastDate.toLocaleDateString("es-VE")
      : "—";
    const lastTimeText = lastDate
      ? lastDate.toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })
      : "Sin registros";
    const recordsHint = reportCount >= 1000
      ? "Alcanzó el límite de 1.000 registros consultados"
      : "Desde la creación de este formato";

    if (tpl.code === "CLI-CNT") {
      const storeRows = Array.from(reportsByStore.entries()).map(([storeId, storeData]) => ({
        name: storeMap.get(storeId) || `Tienda ${storeId}`,
        ...getCortes(storeData.latestAnswers),
      }));
      const totalClients = storeRows.reduce((sum, row) => sum + row.total, 0);
      setIndicators([
        ["CLIENTES CONTADOS", formatNum(totalClients), "Suma del último conteo de cada tienda"],
        ["TIENDAS CON CONTEO", formatNum(storeRows.length), `De ${storesCache.length} tiendas en tu alcance`],
        ["PROMEDIO POR TIENDA", formatNum(storeRows.length ? Math.round(totalClients / storeRows.length) : 0), recordsHint],
      ]);
      if (meta) meta.textContent = `${storeRows.length} tiendas con conteo; se muestra el registro más reciente de cada una.`;
      if (!storeRows.length) {
        setEmptyTableRow(tbody, "Sin conteos de clientes registrados.", summaryColumnCount);
        return;
      }
      tbody.replaceChildren();
      storeRows.forEach((record) => {
        const row = document.createElement("tr");
        [
          record.name,
          formatNum(record.c12),
          formatNum(record.c15),
          formatNum(record.c18),
          formatNum(record.c22),
          formatNum(record.total),
        ].forEach((value, index) => {
          const cell = document.createElement("td");
          cell.textContent = value;
          if (index === 0 || index === 5) {
            const strong = document.createElement("strong");
            strong.textContent = value;
            cell.replaceChildren(strong);
          }
          row.append(cell);
        });
        tbody.append(row);
      });
      return;
    }

    if (tpl.code === "HUR-REG") {
      setIndicators([
        ["CASOS REGISTRADOS", formatNum(reportCount), recordsHint],
        ["TIENDAS AFECTADAS", formatNum(affectedStoreCount), `De ${storesCache.length} tiendas en tu alcance`],
        ["ÚLTIMO CASO", lastDateText, lastTimeText],
      ]);
      if (meta) meta.textContent = `${reportCount} caso(s) de hurto registrados en ${affectedStoreCount} tienda(s).`;
      if (!reportCount) {
        setEmptyTableRow(tbody, "Sin casos de hurto registrados.", summaryColumnCount);
        return;
      }
      tbody.replaceChildren();
      reportsByStore.forEach((storeData, storeId) => {
        const row = document.createElement("tr");
        [
          storeMap.get(storeId) || `Tienda ${storeId}`,
          formatNum(storeData.count),
          formatCashDate(storeData.latest.submitted_at),
        ].forEach((value) => {
          const cell = document.createElement("td");
          cell.textContent = value;
          row.append(cell);
        });
        const evidenceCell = document.createElement("td");
        evidenceCell.innerHTML = storeData.galleryButton || "—";
        row.append(evidenceCell);
        tbody.append(row);
      });
      return;
    }

    setIndicators([
      ["CONSUMOS REGISTRADOS", formatNum(reportCount), recordsHint],
      ["TIENDAS CON CONSUMO", formatNum(affectedStoreCount), `De ${storesCache.length} tiendas en tu alcance`],
      ["ÚLTIMO CONSUMO", lastDateText, lastTimeText],
    ]);
    if (meta) meta.textContent = `${reportCount} reporte(s) de consumo en ${affectedStoreCount} tienda(s).`;
    if (!reportCount) {
      setEmptyTableRow(tbody, "Sin consumos registrados.", summaryColumnCount);
      return;
    }
    tbody.replaceChildren();
    reportsByStore.forEach((storeData, storeId) => {
      const row = document.createElement("tr");
      [
        storeMap.get(storeId) || `Tienda ${storeId}`,
        formatNum(storeData.count),
        formatCashDate(storeData.latest.submitted_at),
      ].forEach((value) => {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(cell);
      });
      const evidenceCell = document.createElement("td");
      evidenceCell.innerHTML = storeData.galleryButton || "—";
      row.append(evidenceCell);
      tbody.append(row);
    });
  }

  async function loadTemplatesAndKpis() {
    const { data: tpls, error: tErr } = await sb
      .from("form_templates")
      .select("id,code,name,category,schema_json,active")
      .in("code", TARGET_CODES)
      .eq("active", true);

    if (tErr) {
      setStatusNotice("Error en form_templates: " + tErr.message, true);
    } else if (Array.isArray(tpls) && tpls.length) {
      templatesCache = TARGET_CODES.map((c) => tpls.find((t) => t.code === c)).filter(Boolean);
      const current = templatesCache.find((t) => t.code === activeCode) || templatesCache[0];
      activeCode = current.code;
      renderFields(current);
      setActiveNav("registros", activeCode);
      document.getElementById("dynStatusNotice")?.remove();
      await loadClientCountsByStore();
    } else {
      setStatusNotice("No se encontraron plantillas activas en form_templates.", true);
    }
  }

  function bindDynamicEvents() {
    document.querySelectorAll("[data-consumption-tab]").forEach((button) => {
      if (button.dataset.bound) return;
      button.dataset.bound = "true";
      button.addEventListener("click", () => {
        state.consumptionSubmode = button.dataset.consumptionTab || "main";
        const tpl = templatesCache.find((item) => item.code === "CON-REG");
        if (tpl) renderFields(tpl);
      });
    });
    document.querySelectorAll('.nav-link[data-page="registros"][data-template]').forEach((btn) => {
      btn.addEventListener("click", async () => {
        const code = btn.dataset.template;
        if (!code) return;
        activeCode = code;
        const tpl = templatesCache.find((t) => t.code === code);
        if (tpl) renderFields(tpl);
        setActiveNav("registros", activeCode);
        await loadClientCountsByStore();
      });
    });

    const form = document.getElementById("dynamicFormSubmission");
    $("countBlockSelect")?.addEventListener("change", () => {
      const tpl = templatesCache.find((item) => item.code === activeCode);
      if (tpl) renderFields(tpl);
    });
    if (form && !form.dataset.bound) {
      form.dataset.bound = "1";
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const storeId = Number(document.getElementById("dynStoreSelect")?.value || 0);
        if (!storeId) {
          setStatusNotice("Selecciona una tienda antes de guardar.", true);
          return;
        }
        const tpl = templatesCache.find((t) => t.code === activeCode) || templatesCache[0];
        if (!tpl) {
          setStatusNotice("Plantilla no cargada.", true);
          return;
        }

        const fd = new FormData(form);
        const answers = {};
        for (const [k, v] of fd.entries()) {
          if (v instanceof File) continue; // los archivos no se serializan en answers_json
          if (k === "countBlockSelect") continue;
          const num = Number(v);
          answers[k] = v !== "" && !Number.isNaN(num) && String(num) === String(v).trim() ? num : v;
        }
        if (tpl.code === "CON-REG") {
          answers.con_record_type = state.consumptionSubmode === "breakage"
            ? "averia_rotura"
            : "consumo";
        }
        const actorFieldPattern =
          /operador|registrad[oa].*por|nombre.*(usuario|operador)|usuario.*(nombre|operador)/i;
        Object.keys(answers).forEach((key) => {
          if (actorFieldPattern.test(key)) answers[key] = getActorName();
        });
        if (tpl.code === "CLI-CNT") {
          const blockIndex = Number($("countBlockSelect")?.value || 0);
          const field = document.querySelector(`[data-count-block-field="${blockIndex}"] input`);
          const value = Number(field?.value);
          if (!Number.isInteger(blockIndex) || blockIndex < 0 || blockIndex > 3 ||
              !Number.isFinite(value) || value < 0) {
            setStatusNotice("Ingresa un valor válido para el tramo seleccionado.", true);
            return;
          }
          answers.count_block_index = blockIndex;
          answers.count_block_value = value;
          answers.count_block_field_key = field.name;
        }

        // Fotos ya subidas a Storage (rutas en buckets privados).
        if (tpl.code === "HUR-REG") answers.hur_fotos = window._uploadedFotoUrls?.hurFotoInvolucrado || [];
        if (tpl.code === "CON-REG") answers.con_fotos = window._uploadedFotoUrls?.conFotoAveria || [];

        // Foliado: se genera ANTES del insert para persistirlo en el registro
        // (requiere new_modules.sql; la columna folio requiere add_folio_column.sql).
        let folioData = null;
        if (["HUR-REG", "CON-REG"].includes(tpl.code)) {
          try {
            const { data: f, error: folioErr } = await sb.rpc("generate_folio", { p_store_id: storeId });
            if (folioErr) console.warn("No se pudo generar el folio:", folioErr.message);
            else folioData = f || null;
          } catch (folioEx) {
            console.warn("No se pudo generar el folio:", folioEx);
          }
          if (folioData) answers.folio = folioData; // copia en answers_json (funciona sin la columna)
        }

        const payload = {
          template_id: tpl.id,
          store_id: storeId,
          submitted_by: state.profile?.id || state.user?.id || null,
          status: "enviado",
          answers_json: answers,
        };
        if (folioData) payload.folio = folioData;
        let error;
        if (tpl.code === "CLI-CNT") {
          ({ error } = await sb.rpc("save_client_count_block", {
            p_store_id: storeId,
            p_block_index: answers.count_block_index,
            p_value: answers.count_block_value,
            p_field_key: answers.count_block_field_key,
          }));
        } else {
          ({ error } = await sb.from("form_submissions").insert(payload));
        }
        // Si aún no se ejecutó add_folio_column.sql, reintenta sin la columna folio.
        if (error && folioData && /folio/i.test(error.message || "")) {
          console.warn("Columna folio no disponible, se guarda solo en answers_json:", error.message);
          delete payload.folio;
          ({ error } = await sb.from("form_submissions").insert(payload));
        }

        if (error) {
          setStatusNotice("Error guardando reporte: " + error.message, true);
          showToast("Error guardando reporte: " + error.message);
          return;
        }

        showToast(`Reporte ${tpl.code} guardado.`);
        setStatusNotice(`Último envío guardado en ${tpl.code}.`);

        if (folioData) {
          showToast(`Folio generado: ${folioData}`);
          const folioWrap = document.getElementById("currentFolioWrap");
          const folioEl = document.getElementById("currentFolio");
          if (folioEl) folioEl.textContent = folioData;
          if (folioWrap) folioWrap.style.display = "";
        }

        window._uploadedFotoUrls.hurFotoInvolucrado = [];
        window._uploadedFotoUrls.conFotoAveria = [];
        form.reset();
        form.querySelectorAll(".foto-preview-grid").forEach((g) => { g.innerHTML = ""; });
        fillDynamicActorFields(parseSchema(tpl.schema_json), form);
        await loadClientCountsByStore();
        if (typeof window.refreshDashboardIndicators === "function") {
          await window.refreshDashboardIndicators();
        }
      });
    }
  }

  window.initDynamicFormatsModule = async () => {
    await loadStoresSelect();
    await loadTemplatesAndKpis();
    bindDynamicEvents();
  };
})();

updateLiveClock();
setInterval(updateLiveClock, 1000);
fetchBcvRate();
setInterval(fetchBcvRate, 30 * 60 * 1000);
bindEvents();

sb.auth.getSession().then(({ data }) => {
  bootstrapSession(data?.session || null);
});

sb.auth.onAuthStateChange((_event, session) => {
  if (session) {
    bootstrapSession(session);
  }
});

// Pestañas de la sección Usuarios. Va aquí y no inline en index.html porque la
// CSP de vercel.json (script-src 'self' https://unpkg.com) bloquea scripts inline.
(function initUsersTabs() {
  const usersPage = $("page-usuarios");
  const bar = usersPage?.querySelector(".users-tabs-bar");
  if (!usersPage || !bar) return;
  bar.addEventListener("click", (event) => {
    const btn = event.target instanceof Element ? event.target.closest(".users-tab") : null;
    if (!btn) return;
    const tab = btn.dataset.tab;
    bar.querySelectorAll(".users-tab").forEach((b) => {
      const isActive = b === btn;
      b.classList.toggle("active", isActive);
      b.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
    usersPage.querySelectorAll(".users-tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.dataset.tabPanel === tab);
    });
  });
})();

/* Compatibilidad con el formulario de visitas anterior; el flujo activo está debajo. */
(function initPlanificacion() {
  if ($("planVisitRows")) return;
  const SHIFTS = { morning: "Mañana", afternoon: "Tarde", night: "Noche" };
  const STATUS_LABELS = { pendiente: "Pendiente", seguimiento: "En seguimiento", finalizado: "Finalizado" };
  const STATUS_NEXT = { pendiente: "seguimiento", seguimiento: "finalizado", finalizado: "pendiente" };
  const WRITE_ROLES = ["admin", "coordinator", "supervisor"];
  const esc = (v) => escapeReceptionHtml(v);
  let planActivities = [];

  function localISO(d) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function currentMondayISO() {
    const d = new Date();
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return localISO(d);
  }
  function planStores() {
    return (state.visibleStores && state.visibleStores.length ? state.visibleStores : state.stores) || [];
  }
  function storeName(id) {
    return planStores().find((s) => String(s.id) === String(id))?.name || `Tienda ${id}`;
  }

  function fillSelects() {
    const stores = planStores();
    const storeOpts = stores.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
    const planStore = $("planStore");
    if (planStore) {
      const prev = planStore.value;
      planStore.innerHTML = storeOpts;
      if (prev) planStore.value = prev;
    }
    const filterStore = $("planFilterStore");
    if (filterStore) {
      const prev = filterStore.value;
      filterStore.innerHTML = `<option value="">Todas</option>${storeOpts}`;
      filterStore.value = prev;
    }
    const filterRegion = $("planFilterRegion");
    if (filterRegion) {
      const regionIds = new Set(stores.map((s) => String(s.region_id)));
      const prev = filterRegion.value;
      filterRegion.innerHTML =
        `<option value="">Todas</option>` +
        (state.regions || [])
          .filter((r) => regionIds.has(String(r.id)))
          .map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`)
          .join("");
      filterRegion.value = prev;
    }
    const newBtn = $("planNewBtn");
    if (newBtn) newBtn.style.display = hasAnyRole(WRITE_ROLES) ? "" : "none";
  }

  function renderActivityRows() {
    const tbody = $("planActivitiesTbody");
    if (!tbody) return;
    if (!planActivities.length) {
      tbody.innerHTML = '<tr><td colspan="4" style="color:#8fa3ae">Sin gestiones. Usa “+ Gestión”.</td></tr>';
      return;
    }
    tbody.innerHTML = planActivities
      .map(
        (act, i) => `
      <tr>
        <td><input type="time" data-idx="${i}" data-field="start_time" class="plan-act-input" value="${esc(act.start_time)}" /></td>
        <td><input type="time" data-idx="${i}" data-field="end_time" class="plan-act-input" value="${esc(act.end_time)}" /></td>
        <td><input type="text" data-idx="${i}" data-field="description" class="plan-act-input" maxlength="300" style="width:100%" value="${esc(act.description)}" /></td>
        <td><button type="button" class="button button-soft" data-rm="${i}" aria-label="Quitar gestión">✕</button></td>
      </tr>`
      )
      .join("");
  }

  function hideForm() {
    const card = $("planFormCard");
    if (card) card.style.display = "none";
    $("planForm")?.reset();
    planActivities = [];
    renderActivityRows();
  }

  async function savePlan(e) {
    e.preventDefault();
    const form = e.currentTarget;
    if (form.dataset.saving) return;
    const storeId = Number($("planStore")?.value || 0);
    const weekStart = $("planWeekStart")?.value;
    if (!storeId || !weekStart) return showToast("Indica semana y tienda.");
    const activities = planActivities.filter((a) => a.start_time || a.end_time || a.description.trim());
    for (const a of activities) {
      if (!a.start_time || !a.end_time || !a.description.trim()) {
        return showToast("Completa inicio, fin y descripción de cada gestión.");
      }
      if (a.start_time === a.end_time) return showToast("La hora de inicio y fin no pueden ser iguales.");
    }
    form.dataset.saving = "1";
    try {
      const { data: plan, error } = await sb
        .from("visit_plans")
        .insert({
          week_start: weekStart,
          store_id: storeId,
          operator_id: state.profile?.id || state.user?.id,
          shift: $("planShift")?.value || "morning",
          status: $("planStatus")?.value || "pendiente",
          notes: $("planNotes")?.value?.trim() || null,
        })
        .select()
        .single();
      if (error) return showToast("Error guardando visita: " + error.message);
      if (activities.length) {
        const { error: actErr } = await sb.from("visit_activities").insert(
          activities.map((a) => ({
            plan_id: plan.id,
            start_time: a.start_time,
            end_time: a.end_time,
            description: a.description.trim(),
          }))
        );
        if (actErr) showToast("Visita guardada, pero falló el registro de gestiones: " + actErr.message);
        else showToast("Visita guardada.");
      } else {
        showToast("Visita guardada.");
      }
      hideForm();
      await loadPlanificacion();
    } finally {
      delete form.dataset.saving;
    }
  }

  async function loadPlanificacion() {
    const tbody = $("planTable");
    const meta = $("planMeta");
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="7">Cargando…</td></tr>';
    let query = sb
      .from("visit_plans")
      .select("id, week_start, store_id, shift, status, notes, operator_id, operator:profiles!visit_plans_operator_id_fkey(full_name, username), visit_activities(id)")
      .order("week_start", { ascending: false })
      .limit(200);
    const week = $("planFilterWeek")?.value;
    const storeF = $("planFilterStore")?.value;
    const regionF = $("planFilterRegion")?.value;
    const statusF = $("planFilterStatus")?.value;
    if (week) query = query.gte("week_start", week);
    if (storeF) query = query.eq("store_id", Number(storeF));
    else if (regionF) {
      const ids = planStores().filter((s) => String(s.region_id) === String(regionF)).map((s) => s.id);
      query = query.in("store_id", ids.length ? ids : [-1]);
    }
    if (statusF) query = query.eq("status", statusF);

    const { data, error } = await query;
    if (error) {
      tbody.innerHTML = `<tr><td colspan="8">Error: ${esc(error.message)}</td></tr>`;
      if (meta) meta.textContent = "No se pudo consultar (¿migración new_modules.sql ejecutada?).";
      return;
    }
    if (meta) meta.textContent = `${data.length} visita(s) encontradas.`;
    if (!data.length) {
      tbody.innerHTML = '<tr><td colspan="7">Sin visitas para los filtros seleccionados.</td></tr>';
      return;
    }
    const canWrite = hasAnyRole(WRITE_ROLES);
    tbody.innerHTML = data
      .map((p) => {
        const responsable = p.operator?.full_name || p.operator?.username || "—";
        const status = STATUS_LABELS[p.status] ? p.status : "pendiente";
        const action = canWrite
          ? `<button type="button" class="button button-soft" data-plan-status="${esc(p.id)}" data-current="${esc(status)}">→ ${esc(STATUS_LABELS[STATUS_NEXT[status]])}</button>`
          : "—";
        return `<tr>
          <td>${esc(p.week_start)}</td>
          <td>${esc(storeName(p.store_id))}</td>
          <td>${esc(SHIFTS[p.shift] || p.shift)}</td>
          <td>${esc(responsable)}</td>
          <td>${(p.visit_activities || []).length}</td>
          <td><span class="estado-pill ${esc(status)}">${esc(STATUS_LABELS[status])}</span></td>
          <td>${action}</td>
        </tr>`;
      })
      .join("");
  }

  async function cycleStatus(btn) {
    const next = STATUS_NEXT[btn.dataset.current] || "pendiente";
    btn.disabled = true;
    const { error } = await sb
      .from("visit_plans")
      .update({ status: next, updated_at: new Date().toISOString() })
      .eq("id", btn.dataset.planStatus);
    if (error) {
      btn.disabled = false;
      return showToast("Error actualizando estado: " + error.message);
    }
    showToast(`Estado actualizado: ${STATUS_LABELS[next]}`);
    await loadPlanificacion();
  }

  function bindOnce() {
    const page = $("page-planificacion");
    if (!page || page.dataset.bound) return;
    page.dataset.bound = "1";

    $("planNewBtn")?.addEventListener("click", () => {
      planActivities = [];
      renderActivityRows();
      if ($("planWeekStart") && !$("planWeekStart").value) $("planWeekStart").value = currentMondayISO();
      $("planFormCard").style.display = "";
    });
    $("planCancelBtn")?.addEventListener("click", hideForm);
    $("planAddActivity")?.addEventListener("click", () => {
      planActivities.push({ start_time: "", end_time: "", description: "" });
      renderActivityRows();
    });
    $("planActivitiesTbody")?.addEventListener("input", (e) => {
      const el = e.target.closest(".plan-act-input");
      if (!el) return;
      const act = planActivities[Number(el.dataset.idx)];
      if (act) act[el.dataset.field] = el.value;
    });
    $("planActivitiesTbody")?.addEventListener("click", (e) => {
      const rm = e.target.closest("[data-rm]");
      if (!rm) return;
      planActivities.splice(Number(rm.dataset.rm), 1);
      renderActivityRows();
    });
    $("planForm")?.addEventListener("submit", savePlan);
    $("planApplyFilters")?.addEventListener("click", loadPlanificacion);
    $("planRefresh")?.addEventListener("click", loadPlanificacion);
    $("planTable")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-plan-status]");
      if (btn) cycleStatus(btn);
    });
  }

  function initPlanPage() {
    bindOnce();
    fillSelects();
    renderActivityRows();
    loadPlanificacion();
  }

  document.querySelectorAll('[data-page="planificacion"]').forEach((link) => {
    link.addEventListener("click", () => setTimeout(initPlanPage, 50));
  });
})();

/* MÓDULO: AGENDA DE VISITAS, CONFIRMACIÓN DE TIENDA Y VALIDACIÓN CECOM */
(function initVisitWorkflow() {
  const DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
  const TASK_STATES = ["En proceso", "Seguimiento", "Consolidado"];
  let visitRows = [];
  let selectedPlanId = null;
  const esc = (value) => escapeReceptionHtml(value);

  function todayISO() {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Caracas",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date()).map((part) => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }
  function dateOffsetISO(isoDate, days) {
    const date = new Date(`${isoDate}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }
  function mondayOf() {
    const date = new Date(`${todayISO()}T12:00:00Z`);
    return dateOffsetISO(todayISO(), -((date.getUTCDay() + 6) % 7));
  }
  function dateFromWeek(offset) {
    const input = $("planWeekStart")?.value;
    if (!input) return "";
    return dateOffsetISO(input, Number(offset));
  }
  function storesForVisits() {
    return state.visibleStores || [];
  }
  function storeLabel(storeId) {
    return storesForVisits().find((store) => String(store.id) === String(storeId))?.name || `Tienda ${storeId}`;
  }
  function storesOptions(selected = "") {
    return storesForVisits().map((store) =>
      `<option value="${esc(store.id)}" ${String(store.id) === String(selected) ? "selected" : ""}>${esc(store.name)}</option>`
    ).join("");
  }
  function renderPlanRows() {
    const container = $("planVisitRows");
    if (!container) return;
    container.innerHTML = visitRows.map((row, index) => `
      <article class="visit-plan-entry">
        <label class="field-label">DÍA DE VISITA
          <select class="visit-row-input" data-index="${index}" data-field="day" aria-label="Día de visita">${DAYS.map((day, dayIndex) =>
            `<option value="${dayIndex}" ${Number(row.day) === dayIndex ? "selected" : ""}>${day}</option>`
          ).join("")}</select>
          <small>${esc(dateFromWeek(row.day))}</small>
        </label>
        <label class="field-label">TIENDA
          <select class="visit-row-input" data-index="${index}" data-field="storeId" required aria-label="Tienda">${storesOptions(row.storeId)}</select>
        </label>
        <label class="field-label visit-plan-tasks-field">TAREAS / OBJETIVOS
          <textarea class="visit-row-input" data-index="${index}" data-field="tasksText" maxlength="4000" placeholder="Describe las tareas u objetivos de esta visita" required>${esc(row.tasksText)}</textarea>
        </label>
        <button class="button button-soft" type="button" data-remove-visit="${index}" aria-label="Quitar visita">Quitar visita</button>
      </article>
    `).join("");
  }
  function addPlanningRow(day = visitRows.length % 7) {
    visitRows.push({ day, storeId: storesForVisits()[0]?.id || "", tasksText: "" });
    renderPlanRows();
  }
  function openPlanningForm() {
    const weekStart = $("planWeekStart");
    if (weekStart && !weekStart.value) weekStart.value = mondayOf();
    visitRows = [];
    addPlanningRow(0);
    $("planFormCard").style.display = "";
  }
  function closePlanningForm() {
    $("planFormCard").style.display = "none";
    $("planForm")?.reset();
    visitRows = [];
    renderPlanRows();
  }
  function renderTaskList(tasks) {
    return (tasks || []).length
      ? tasks.map((task) => `• ${esc(task.description)}`).join("<br>")
      : "Sin tareas previstas";
  }
  function taskByPlan(rows) {
    return rows.map((row) => {
      const tasks = renderTaskList(row.visit_plan_tasks);
      const supervisor = row.supervisor_confirmed_at
        ? `Confirmado · ${new Date(row.supervisor_confirmed_at).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })}`
        : "Pendiente";
      const cecomState = row.cecom_checkin_at
        ? `Llegada ${new Date(row.cecom_checkin_at).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })}${row.cecom_checkout_at ? `<br>Salida ${new Date(row.cecom_checkout_at).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })}` : ""}`
        : "Pendiente";
      const supervisorCheckout = row.supervisor_checkout_confirmed_at
        ? new Date(row.supervisor_checkout_confirmed_at).toLocaleString("es-VE")
        : "Pendiente";
      const coordinatorTime = row.coordinator_arrived_at
        ? `Llegada ${new Date(row.coordinator_arrived_at).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })} · salida ${row.coordinator_departed_at ? new Date(row.coordinator_departed_at).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" }) : "Pendiente"} · ${formatVisitDuration(row.coordinator_arrived_at, row.coordinator_departed_at)}`
        : "Sin marca";
      return `<tr>
        <td>${esc(row.visit_date)}</td><td>${esc(row.store?.name || storeLabel(row.store_id))}</td>
        <td>${esc(row.coordinator_name || row.operator?.full_name || row.operator?.username || "—")}</td>
        <td>${tasks}</td><td>${supervisor}</td><td>${cecomState}</td><td>${coordinatorTime}</td><td>${supervisorCheckout}</td>
      </tr>`;
    }).join("");
  }
  async function saveWeeklyPlan(event) {
    event.preventDefault();
    const monday = $("planWeekStart")?.value;
    if (!monday || new Date(`${monday}T12:00:00Z`).getUTCDay() !== 1) {
      return showToast("Selecciona un lunes como inicio de la semana.");
    }
    if (!visitRows.length) return showToast("Agrega al menos una visita.");
    const visits = visitRows.map((row) => ({
      visit_date: dateFromWeek(row.day),
      store_id: Number(row.storeId),
      tasks: row.tasksText.split("\n").map((task) => task.trim()).filter(Boolean),
    }));
    if (visits.some((visit) => !visit.store_id || !visit.tasks.length)) {
      return showToast("Cada visita debe tener una tienda y al menos una tarea prevista.");
    }
    const form = event.currentTarget;
    if (form.dataset.saving) return;
    form.dataset.saving = "1";
    try {
      const { data, error } = await sb.rpc("save_visit_week", {
        p_week_start: monday,
        p_visits: visits,
      });
      if (error) return showToast(`No se pudo publicar la semana: ${error.message}`);
      closePlanningForm();
      showToast(`${data} visita(s) publicadas para supervisores y CECOM.`);
      await window.loadVisitPlanning?.();
    } finally {
      delete form.dataset.saving;
    }
  }
  async function loadVisitPlanning() {
    const tbody = $("planTable");
    if (!tbody || !state.profile || !hasAnyRole(["admin", "coordinator"])) return;
    tbody.innerHTML = '<tr><td colspan="8">Cargando agenda…</td></tr>';
    const { data, error } = await sb
      .from("visit_plans")
      .select("id,visit_date,store_id,operator_id,coordinator_name,coordinator_arrived_at,coordinator_departed_at,supervisor_confirmed_at,cecom_checkin_at,cecom_checkout_at,supervisor_checkout_confirmed_at,store:stores(name),operator:profiles!visit_plans_operator_id_fkey(full_name,username),visit_plan_tasks(description)")
      .gte("visit_date", dateOffsetISO(todayISO(), -14))
      .order("visit_date", { ascending: true })
      .limit(250);
    if (error) {
      tbody.innerHTML = `<tr><td colspan="8">Error: ${esc(error.message)}</td></tr>`;
      $("planMeta").textContent = "Aplica la migración coordinator-visit-workflow.sql en Supabase.";
      return;
    }
    $("planMeta").textContent = `${data.length} visita(s) en agenda.`;
    tbody.innerHTML = data.length ? taskByPlan(data) : '<tr><td colspan="8">No hay visitas publicadas en este período.</td></tr>';
  }
  async function loadSupervisorVisitAlert() {
    const card = $("visitSupervisorAlert");
    if (!card || state.profile?.role !== "supervisor" || !state.profile.store_id) return;
    const { data, error } = await sb
      .from("visit_plans")
      .select("id,visit_date,coordinator_name,coordinator_departed_at,supervisor_confirmed_at,cecom_checkin_at,cecom_checkout_at,supervisor_checkout_confirmed_at,visit_plan_tasks(description)")
      .eq("store_id", state.profile.store_id)
      .eq("visit_date", todayISO())
      .order("created_at", { ascending: true });
    if (error) {
      console.error("No se pudo consultar la visita coordinada de hoy:", error);
      return;
    }
    const visit = data?.[0];
    if (!visit) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    card.dataset.planId = visit.id;
    $("visitSupervisorTitle").textContent = visit.coordinator_name || "Coordinador asignado";
    $("visitSupervisorTasks").innerHTML = renderTaskList(visit.visit_plan_tasks);
    $("visitSupervisorStatus").textContent = visit.supervisor_confirmed_at
      ? `Llegada confirmada a las ${new Date(visit.supervisor_confirmed_at).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })}. CECOM puede validar el ingreso.`
      : "Confirma cuando el coordinador se presente en la tienda.";
    $("visitSupervisorConfirm").disabled = Boolean(visit.supervisor_confirmed_at);
    $("visitSupervisorConfirm").textContent = visit.supervisor_confirmed_at ? "Llegada confirmada" : "Aceptar ingreso / Confirmar llegada";
    const exitButton = $("visitSupervisorCheckoutConfirm");
    if (exitButton) {
      exitButton.hidden = !visit.coordinator_departed_at || Boolean(visit.supervisor_checkout_confirmed_at);
      exitButton.disabled = !visit.coordinator_departed_at || Boolean(visit.supervisor_checkout_confirmed_at);
      exitButton.textContent = visit.supervisor_checkout_confirmed_at ? "Salida confirmada" : "Confirmar salida";
    }
    if (visit.supervisor_checkout_confirmed_at) {
      $("visitSupervisorStatus").textContent += ` Salida confirmada a las ${new Date(visit.supervisor_checkout_confirmed_at).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })}.`;
    } else if (visit.coordinator_departed_at) {
      $("visitSupervisorStatus").textContent += " El coordinador registró su salida; confirma el retiro para que CECOM valide el cierre.";
    }
  }
  async function confirmSupervisorVisit() {
    const button = $("visitSupervisorConfirm");
    const planId = $("visitSupervisorAlert")?.dataset.planId;
    if (!planId || !button || button.disabled) return;
    button.disabled = true;
    const { error } = await sb.rpc("confirm_supervisor_visit", { p_plan_id: planId });
    if (error) {
      button.disabled = false;
      return showToast(`No se pudo confirmar la llegada: ${error.message}`);
    }
    showToast("Llegada del coordinador confirmada.");
    await loadSupervisorVisitAlert();
  }
  async function confirmSupervisorCheckout() {
    const button = $("visitSupervisorCheckoutConfirm");
    const planId = $("visitSupervisorAlert")?.dataset.planId;
    if (!planId || !button || button.disabled) return;
    button.disabled = true;
    const { error } = await sb.rpc("confirm_supervisor_checkout", { p_plan_id: planId });
    if (error) {
      button.disabled = false;
      return showToast(`No se pudo confirmar la salida: ${error.message}`);
    }
    showToast("Salida del coordinador confirmada por el supervisor.");
    await loadSupervisorVisitAlert();
  }
  async function loadCecomVisitValidation() {
    const tbody = $("cecomVisitsTable");
    const viewerRole = state.profile?.role;
    const allowedViewerRoles = ["admin", "cecom", "gerente", "manager", "national_manager", "gerente_nacional"];
    if (!tbody || !allowedViewerRoles.includes(viewerRole)) return;
    tbody.innerHTML = '<tr><td colspan="9">Cargando visitas…</td></tr>';
    const today = todayISO();
    const until = dateOffsetISO(today, 7);
    const { data, error } = await sb
      .from("visit_plans")
      .select("id,visit_date,store_id,coordinator_name,supervisor_confirmed_at,cecom_checkin_at,cecom_checkout_at,supervisor_checkout_confirmed_at,store:stores(name),visit_plan_tasks(description)")
      .gte("visit_date", today)
      .lte("visit_date", until)
      .order("visit_date", { ascending: true })
      .limit(250);
    if (error) {
      tbody.innerHTML = `<tr><td colspan="9">Error: ${esc(error.message)}</td></tr>`;
      $("cecomVisitsMeta").textContent = "Aplica las migraciones de flujo de visitas en Supabase.";
      return;
    }
    $("cecomVisitsMeta").textContent = `${data.length} visita(s) de hoy y los próximos siete días.`;
    tbody.innerHTML = data.length ? data.map((visit) => {
      const todayVisit = visit.visit_date === today;
      const supervisor = visit.supervisor_confirmed_at
        ? `Confirmado · ${new Date(visit.supervisor_confirmed_at).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })}`
        : "Pendiente";
      const checkin = visit.cecom_checkin_at
        ? new Date(visit.cecom_checkin_at).toLocaleString("es-VE")
        : "Pendiente";
      const checkout = visit.cecom_checkout_at
        ? new Date(visit.cecom_checkout_at).toLocaleString("es-VE")
        : "Pendiente";
      const supervisorCheckout = visit.supervisor_checkout_confirmed_at
        ? new Date(visit.supervisor_checkout_confirmed_at).toLocaleString("es-VE")
        : "Pendiente";
      const canValidate = viewerRole === "cecom";
      const canCheckin = canValidate && todayVisit && visit.supervisor_confirmed_at && !visit.cecom_checkin_at;
      const canCheckout = canValidate && todayVisit && visit.cecom_checkin_at &&
        visit.supervisor_checkout_confirmed_at && !visit.cecom_checkout_at;
      const actions = [
        canCheckin ? `<button class="button button-primary" data-visit-checkin="${esc(visit.id)}">Validar llegada</button>` : "",
        canCheckout ? `<button class="button button-soft" data-visit-checkout="${esc(visit.id)}">Registrar salida</button>` : "",
      ].filter(Boolean).join(" ") || "—";
      return `<tr><td>${esc(visit.visit_date)}</td><td>${esc(visit.store?.name || storeLabel(visit.store_id))}</td>
        <td>${esc(visit.coordinator_name || "—")}</td>
        <td>${renderTaskList(visit.visit_plan_tasks)}</td><td>${supervisor}</td><td>${checkin}</td><td>${checkout}</td><td>${supervisorCheckout}</td><td>${actions}</td></tr>`;
    }).join("") : '<tr><td colspan="9">No hay visitas en este período.</td></tr>';
  }
  async function validateCecomVisit(button, rpcName) {
    const id = button.dataset.visitCheckin || button.dataset.visitCheckout;
    button.disabled = true;
    const { error } = await sb.rpc(rpcName, { p_plan_id: id });
    if (error) {
      button.disabled = false;
      return showToast(`No se pudo registrar la validación: ${error.message}`);
    }
    showToast(rpcName === "validate_visit_checkin" ? "Llegada validada con la confirmación del supervisor." : "Salida del coordinador registrada.");
    await loadCecomVisitValidation();
    if (rpcName === "validate_visit_checkin") await window.loadCoordinatorVisitPanel?.();
  }
  async function loadCoordinatorVisitPanel() {
    const tbody = $("coordTodayVisits");
    if (!tbody || !hasAnyRole(["admin", "coordinator"])) return;
    tbody.innerHTML = '<tr><td colspan="5">Cargando agenda de hoy…</td></tr>';
    const { data, error } = await sb
      .from("visit_plans")
      .select("id,visit_date,store_id,operator_id,coordinator_name,coordinator_arrived_at,coordinator_departed_at,supervisor_confirmed_at,cecom_checkin_at,cecom_checkout_at,store:stores(name),visit_plan_tasks(description),visit_daily_tasks(description,status)")
      .eq("visit_date", todayISO())
      .order("created_at", { ascending: true });
    if (error) {
      tbody.innerHTML = `<tr><td colspan="8">Error: ${esc(error.message)}</td></tr>`;
      $("coordTodayMeta").textContent = "No se pudo consultar el flujo de visitas.";
      return;
    }
    if (!state.visitDurationTimer) {
      state.visitDurationTimer = setInterval(() => {
        document.querySelectorAll("[data-coordinator-duration]").forEach((duration) => {
          duration.textContent = formatVisitDuration(
            duration.dataset.coordinatorDuration,
            duration.dataset.coordinatorEnd || null
          );
        });
      }, 60_000);
    }
    const ownVisits = state.profile.role === "coordinator"
      ? data.filter((visit) => String(visit.operator_id) === String(state.profile.id))
      : data;
    $("coordTodayMeta").textContent = `${ownVisits.length} visita(s) para hoy.`;
    tbody.innerHTML = ownVisits.length ? ownVisits.map((visit) => {
      const checkin = visit.cecom_checkin_at
        ? `Validado ${new Date(visit.cecom_checkin_at).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })}`
        : "Pendiente CECOM";
      const arrived = visit.coordinator_arrived_at
        ? new Date(visit.coordinator_arrived_at).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })
        : "Pendiente";
      const departed = visit.coordinator_departed_at
        ? new Date(visit.coordinator_departed_at).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })
        : "Pendiente";
      const duration = visit.coordinator_arrived_at
        ? `<span data-coordinator-duration="${esc(visit.coordinator_arrived_at)}" data-coordinator-end="${esc(visit.coordinator_departed_at || "")}">${formatVisitDuration(visit.coordinator_arrived_at, visit.coordinator_departed_at)}</span>`
        : "—";
      const canMark = state.profile.role === "coordinator" &&
        String(visit.operator_id) === String(state.profile.id);
      const arrivalAction = canMark && visit.cecom_checkin_at && !visit.coordinator_arrived_at
        ? `<button class="button button-soft" data-coordinator-arrival="${esc(visit.id)}">Registrar llegada</button>` : "";
      const departureAction = canMark && visit.coordinator_arrived_at && !visit.coordinator_departed_at
        ? `<button class="button button-soft" data-coordinator-departure="${esc(visit.id)}">Registrar salida</button>` : "";
      const manage = state.profile.role === "coordinator"
        && String(visit.operator_id) === String(state.profile.id)
        && visit.cecom_checkin_at && !visit.cecom_checkout_at
        ? `<button class="button button-soft" data-manage-visit="${esc(visit.id)}">Gestionar día</button>`
        : "Disponible después del check-in CECOM";
      const actions = [arrivalAction, departureAction, manage].filter(Boolean).join(" ") || "—";
      const managedTasks = visit.visit_daily_tasks || [];
      const taskSummary = `${renderTaskList(visit.visit_plan_tasks)}${managedTasks.length
        ? `<br><small>Gestionadas (${managedTasks.filter((task) => task.status === "Completada").length}/${managedTasks.length}): ${managedTasks.map((task) => `${esc(task.description)} · ${esc(task.status)}`).join("; ")}</small>`
        : ""}`;
      return `<tr><td>${esc(visit.store?.name || storeLabel(visit.store_id))}<br><small>${esc(visit.coordinator_name || "Coordinador")}</small></td>
        <td>${taskSummary}</td><td>${visit.supervisor_confirmed_at ? "Confirmada" : "Pendiente"}</td>
        <td>${checkin}</td><td>${arrived}</td><td>${departed}</td><td>${duration}</td><td>${actions}</td></tr>`;
    }).join("") : '<tr><td colspan="8">No hay visitas programadas para hoy.</td></tr>';
  }
  async function markCoordinatorVisitTime(button, action) {
    const planId = button.dataset[action === "arrival" ? "coordinatorArrival" : "coordinatorDeparture"];
    if (!planId) return;
    button.disabled = true;
    const { error } = await sb.rpc("record_coordinator_visit_time", {
      p_plan_id: planId,
      p_action: action,
    });
    if (error) {
      button.disabled = false;
      return showToast(`No se pudo registrar la ${action === "arrival" ? "llegada" : "salida"}: ${error.message}`);
    }
    showToast(action === "arrival" ? "Llegada registrada." : "Salida registrada.");
    await loadCoordinatorVisitPanel();
  }
  async function loadDailyTasks(planId) {
    const panel = $("coordTaskPanel");
    const tbody = $("coordDailyTasks");
    if (!panel || !tbody) return;
    selectedPlanId = planId;
    panel.hidden = false;
    const plan = await sb.from("visit_plans")
      .select("id,store:stores(name),visit_date")
      .eq("id", planId)
      .maybeSingle();
    if (plan.error || !plan.data) {
      return showToast(`No se pudo abrir la gestión: ${plan.error?.message || "visita no disponible"}`);
    }
    $("coordTaskTitle").textContent = `Gestión del día · ${plan.data.store?.name || "Tienda"} · ${plan.data.visit_date}`;
    const { data, error } = await sb.from("visit_daily_tasks")
      .select("id,description,observations,status")
      .eq("plan_id", planId)
      .order("created_at", { ascending: true });
    if (error) {
      tbody.innerHTML = `<tr><td colspan="4">Error: ${esc(error.message)}</td></tr>`;
      return;
    }
    tbody.innerHTML = data.length ? data.map((task) => `
      <tr data-daily-task="${esc(task.id)}">
        <td><input data-task-field="description" maxlength="500" value="${esc(task.description)}" aria-label="Descripción de gestión" /></td>
        <td><textarea data-task-field="observations" maxlength="2000" aria-label="Observaciones">${esc(task.observations)}</textarea></td>
        <td><select data-task-field="status" aria-label="Estado obligatorio">${TASK_STATES.map((status) =>
          `<option ${task.status === status ? "selected" : ""}>${status}</option>`
        ).join("")}</select></td>
        <td><button class="button button-soft" type="button" data-save-daily-task="${esc(task.id)}">Guardar</button></td>
      </tr>
    `).join("") : '<tr><td colspan="4">Aún no hay tareas cargadas. Agrega la gestión realizada.</td></tr>';
  }
  async function saveDailyTask(button) {
    const row = button.closest("tr[data-daily-task]");
    if (!row) return;
    const fields = Object.fromEntries([...row.querySelectorAll("[data-task-field]")].map((input) => [input.dataset.taskField, input.value.trim()]));
    if (!fields.description || !TASK_STATES.includes(fields.status)) return showToast("La descripción y el estado son obligatorios.");
    button.disabled = true;
    const { error } = await sb.from("visit_daily_tasks")
      .update({ ...fields, updated_at: new Date().toISOString() })
      .eq("id", row.dataset.dailyTask);
    button.disabled = false;
    if (error) return showToast(`No se pudo guardar la gestión: ${error.message}`);
    showToast("Gestión actualizada.");
  }
  async function addDailyTask(event) {
    event.preventDefault();
    if (!selectedPlanId) return showToast("Selecciona una visita con llegada validada.");
    const description = $("coordTaskDescription").value.trim();
    if (!description) return showToast("Escribe la descripción de la gestión.");
    const { error } = await sb.from("visit_daily_tasks").insert({
      plan_id: selectedPlanId,
      description,
      observations: $("coordTaskObservations").value.trim(),
      status: $("coordTaskStatus").value,
      created_by: state.profile.id,
    });
    if (error) return showToast(`No se pudo agregar la gestión: ${error.message}`);
    $("coordTaskForm").reset();
    await loadDailyTasks(selectedPlanId);
  }
  function bindVisitWorkflow() {
    $("planNewBtn")?.addEventListener("click", openPlanningForm);
    $("planCancelBtn")?.addEventListener("click", closePlanningForm);
    $("planAddVisitRow")?.addEventListener("click", () => addPlanningRow());
    $("planVisitRows")?.addEventListener("input", (event) => {
      const input = event.target.closest(".visit-row-input");
      if (input) visitRows[Number(input.dataset.index)][input.dataset.field] = input.value;
    });
    $("planVisitRows")?.addEventListener("change", (event) => {
      const input = event.target.closest(".visit-row-input");
      if (!input) return;
      visitRows[Number(input.dataset.index)][input.dataset.field] = input.value;
      renderPlanRows();
    });
    $("planVisitRows")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-remove-visit]");
      if (!button) return;
      visitRows.splice(Number(button.dataset.removeVisit), 1);
      renderPlanRows();
    });
    $("visitSupervisorCheckoutConfirm")?.addEventListener("click", confirmSupervisorCheckout);
    $("planForm")?.addEventListener("submit", saveWeeklyPlan);
    $("planWeekStart")?.addEventListener("change", renderPlanRows);
    $("planRefresh")?.addEventListener("click", loadVisitPlanning);
    $("coordPanelRefresh")?.addEventListener("click", loadCoordinatorVisitPanel);
    $("cecomVisitsRefresh")?.addEventListener("click", loadCecomVisitValidation);
    $("visitSupervisorConfirm")?.addEventListener("click", confirmSupervisorVisit);
    $("cecomVisitsTable")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-visit-checkin], [data-visit-checkout]");
      if (!button) return;
      validateCecomVisit(button, button.dataset.visitCheckin ? "validate_visit_checkin" : "validate_visit_checkout");
    });
    $("coordTodayVisits")?.addEventListener("click", (event) => {
      const arrival = event.target.closest("[data-coordinator-arrival]");
      if (arrival) return markCoordinatorVisitTime(arrival, "arrival");
      const departure = event.target.closest("[data-coordinator-departure]");
      if (departure) return markCoordinatorVisitTime(departure, "departure");
      const button = event.target.closest("[data-manage-visit]");
      if (button) loadDailyTasks(button.dataset.manageVisit);
    });
    $("coordDailyTasks")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-save-daily-task]");
      if (button) saveDailyTask(button);
    });
    $("coordTaskForm")?.addEventListener("submit", addDailyTask);
  }
  bindVisitWorkflow();
  window.loadVisitPlanning = loadVisitPlanning;
  window.loadSupervisorVisitAlert = loadSupervisorVisitAlert;
  window.loadCecomVisitValidation = loadCecomVisitValidation;
  window.loadCoordinatorVisitPanel = loadCoordinatorVisitPanel;
  window.subscribeVisitWorkflow = () => {
    if (state.visitWorkflowChannel || !state.profile?.id) return;
    state.visitWorkflowChannel = sb
      .channel(`visit-workflow-${state.profile.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "visit_plans" }, () => {
        const activePage = document.querySelector(".page.active")?.id;
        if (state.profile?.role === "supervisor" && activePage === "page-dashboard") loadSupervisorVisitAlert();
        if (hasAnyRole(["admin", "cecom", "gerente", "manager", "national_manager", "gerente_nacional"]) && activePage === "page-visitas-cecom") loadCecomVisitValidation();
        if (hasAnyRole(["admin", "coordinator"])) {
          if (activePage === "page-panel-coordinador") loadCoordinatorVisitPanel();
          if (activePage === "page-planificacion") loadVisitPlanning();
        }
      })
      .subscribe();
  };
  window.refreshSupervisorVisitAlert = loadSupervisorVisitAlert;
})();

/* MÓDULO: DESGLOSE DE PRODUCTOS EN CONTROL FINAL */
(function initControlFinalDesglose() {
  let cfProducts = [];
  const esc = (v) => escapeReceptionHtml(v);

  function renderCfRows() {
    const tbody = $("cfDesgloseTbody");
    if (!tbody) return;
    if (!cfProducts.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="color:#8fa3ae">Sin productos. Usa “+ Producto”.</td></tr>';
      return;
    }
    tbody.innerHTML = cfProducts
      .map(
        (p, i) => `
      <tr>
        <td><input type="text" data-cf-idx="${i}" data-field="producto" maxlength="120" style="width:100%" value="${esc(p.producto)}" /></td>
        <td><input type="number" data-cf-idx="${i}" data-field="cantidad" min="0" step="1" style="width:70px" value="${esc(p.cantidad)}" /></td>
        <td><input type="number" data-cf-idx="${i}" data-field="monto_bs" min="0" step="0.01" style="width:100px" value="${esc(p.monto_bs)}" /></td>
        <td><input type="number" data-cf-idx="${i}" data-field="monto_usd" min="0" step="0.01" style="width:90px" value="${esc(p.monto_usd)}" /></td>
        <td><button type="button" class="button button-soft" data-cf-rm="${i}" aria-label="Quitar producto">✕</button></td>
      </tr>`
      )
      .join("");
  }

  $("cfAddProducto")?.addEventListener("click", () => {
    cfProducts.push({ producto: "", cantidad: "", monto_bs: "", monto_usd: "" });
    renderCfRows();
  });
  $("cfDesgloseTbody")?.addEventListener("input", (e) => {
    const el = e.target.closest("[data-cf-idx]");
    if (!el) return;
    const p = cfProducts[Number(el.dataset.cfIdx)];
    if (!p) return;
    p[el.dataset.field] = el.value;
    // Autocalcula $ a partir de Bs con la tasa del formulario si $ está vacío o fue autocalculado.
    if (el.dataset.field === "monto_bs") {
      const rate = Number($("cfRate")?.value || state.bcvRate || 0);
      const usdInput = el.closest("tr")?.querySelector('[data-field="monto_usd"]');
      if (rate > 0 && usdInput && (!p.monto_usd || p._autoUsd)) {
        p.monto_usd = (Number(el.value || 0) / rate).toFixed(2);
        p._autoUsd = true;
        usdInput.value = p.monto_usd;
      }
    } else if (el.dataset.field === "monto_usd") {
      p._autoUsd = false;
    }
  });
  $("cfDesgloseTbody")?.addEventListener("click", (e) => {
    const rm = e.target.closest("[data-cf-rm]");
    if (!rm) return;
    cfProducts.splice(Number(rm.dataset.cfRm), 1);
    renderCfRows();
  });

  // Expuesto para el submit de controlFinalForm (answers_json.desglose_productos).
  window.getCfDesglose = () =>
    cfProducts
      .filter((p) => String(p.producto).trim())
      .map((p) => ({
        producto: String(p.producto).trim(),
        cantidad: Number(p.cantidad || 0),
        monto_bs: Number(p.monto_bs || 0),
        monto_usd: Number(p.monto_usd || 0),
      }));
  window.resetCfDesglose = () => {
    cfProducts = [];
    renderCfRows();
  };
  renderCfRows();
})();

/* ════════════════════════════════════════════
   MÓDULO: FOTO UPLOAD — Preview + Supabase Storage
   (requiere supabase/migrations/storage_buckets.sql)
   ════════════════════════════════════════════ */
// Map: inputId → [{bucket, path}, …] de fotos ya subidas (buckets privados: se guarda la ruta, no URL pública)
window._uploadedFotoUrls = window._uploadedFotoUrls || {};

const FOTO_BUCKETS = {
  hurFotoInvolucrado: "fotos-hurtos",
  conFotoAveria: "fotos-averias",
};
const FOTO_EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

document.addEventListener("change", async (e) => {
  const input = e.target;
  const previewId = input?.dataset?.fotoPreview;
  if (!previewId || input.type !== "file") return;
  const grid = document.getElementById(previewId);
  const files = [...(input.files || [])].filter((f) => f.type.startsWith("image/")).slice(0, 5);
  window._uploadedFotoUrls[input.id] = [];
  if (grid) {
    grid.querySelectorAll("img").forEach((img) => URL.revokeObjectURL(img.src));
    grid.innerHTML = files
      .map(() => '<div style="width:80px;height:80px;border-radius:8px;background:#edf1f0;display:flex;align-items:center;justify-content:center;font-size:20px">⏳</div>')
      .join("");
  }
  if (!files.length) return;

  const bucket = FOTO_BUCKETS[input.id];
  const uploaded = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const ext = FOTO_EXT[file.type] || (file.name.split(".").pop() || "jpg").toLowerCase();
    const path = `${state.profile?.id || state.user?.id || "anon"}/${Date.now()}_${i}.${ext}`;
    if (bucket && sb) {
      try {
        const { error } = await sb.storage.from(bucket).upload(path, file, { upsert: false, contentType: file.type });
        if (error) console.warn(`[foto-upload] Error subiendo ${file.name}:`, error.message);
        else uploaded.push({ bucket, path });
      } catch (err) {
        console.warn("[foto-upload] Excepción:", err?.message || err);
      }
    }
    if (grid && grid.children[i]) {
      const img = document.createElement("img");
      img.src = URL.createObjectURL(file);
      img.alt = "Vista previa";
      img.style.cssText = "width:80px;height:80px;object-fit:cover;border-radius:8px;border:1.5px solid #d8e3e6";
      grid.replaceChild(img, grid.children[i]);
    }
  }

  window._uploadedFotoUrls[input.id] = uploaded;
  if (bucket) {
    showToast(
      uploaded.length === files.length
        ? `${uploaded.length} foto(s) subida(s) correctamente.`
        : `${uploaded.length}/${files.length} fotos subidas (revisa la consola para errores).`
    );
  }
});
