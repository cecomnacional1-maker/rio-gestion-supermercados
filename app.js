const SUPABASE_URL = "https://pmvxgherwdyzbhvzyfio.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_UW0FhVC5VBE_z8ty7jDWuA_Vg2pUHI8";

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
window.sb = sb;

const state = {
  user: null,
  profile: null,
  regions: [],
  stores: [],
  visibleStores: [],
  profiles: [],
  fuelLogs: [],
  shifts: [],
  audioCtx: null,
  alarmInterval: null,
  alarmChannel: null,
};

const ROLE_LABELS = {
  admin: "Administrador Nacional",
  cecom: "CECOM Nacional",
  coordinator: "Coordinador Regional",
  supervisor: "Supervisor de Tienda",
  operator: "Operador",
};

const FORMAT_META = {
  "CLI-CNT": {
    eyebrow: "AFUENCIA · CORTES MILITARES",
    title: "Conteo de clientes",
    subtitle: "Registro por franjas (12:00, 15:00, 18:00, 22:00 y 00:00 opcional).",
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
  const currentToken = sessData?.session?.access_token;
  if (currentToken) return currentToken;

  const { data: refreshed, error } = await sb.auth.refreshSession();
  if (error || !refreshed?.session?.access_token) return null;
  return refreshed.session.access_token;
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

function showToast(msg) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 3200);
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function formatNum(n) {
  return new Intl.NumberFormat("es-VE").format(Number(n || 0));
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
  document.querySelectorAll(".page").forEach((p) => p.classList.remove("active"));
  const target = $(`page-${pageId}`);
  if (target) target.classList.add("active");
  setActiveNav(pageId, templateCode);
  document.body.classList.remove("menu-open");

  if (pageId === "valijas" && typeof window.refreshValijasModule === "function") {
    window.refreshValijasModule();
  }
  if (pageId === "arqueos" && typeof window.refreshArqueosModule === "function") {
    window.refreshArqueosModule();
  }
  if (pageId === "pernocta" && typeof window.refreshRondasModule === "function") {
    window.refreshRondasModule();
  }
  if (pageId === "dashboard" && typeof window.refreshDashboardIndicators === "function") {
    window.refreshDashboardIndicators();
  }
}

function applyRolePermissions() {
  const role = state.profile.role;
  const userNameEl = $("userName");
  const userScopeEl = $("userScope");
  const avatarEl = $("userAvatar");
  if (userNameEl) userNameEl.textContent = state.profile.full_name || state.profile.username;
  if (userScopeEl) userScopeEl.textContent = ROLE_LABELS[role] || role;
  if (avatarEl) avatarEl.textContent = (state.profile.full_name || state.profile.username || "R")[0].toUpperCase();

  const showUsers = ["admin", "coordinator", "supervisor"].includes(role);
  const usersNav = document.querySelector('.nav-link[data-page="usuarios"]');
  if (usersNav) usersNav.style.display = showUsers ? "" : "none";

  if (role === "operator") {
    ["dashboard", "afluencia", "pernocta", "historial"].forEach((p) => {
      const el = document.querySelector(`.nav-link[data-page="${p}"]`);
      if (el) el.style.display = "none";
    });
    switchPage("registros", "CLI-CNT");
  }

  const capEditor = $("fuelCapacityEditor");
  if (capEditor) {
    capEditor.style.display = ["admin", "coordinator", "supervisor"].includes(role) ? "block" : "none";
  }

  const schedAdmin = $("scheduleAdminCard");
  if (schedAdmin) {
    schedAdmin.style.display = ["admin", "coordinator", "supervisor"].includes(role) ? "" : "none";
  }
  const goalCard = $("goalCard");
  if (goalCard) {
    goalCard.style.display = role === "admin" ? "" : "none";
  }

  const triggerBtn = $("alarmTriggerBtn");
  if (triggerBtn) {
    triggerBtn.style.display = ["admin", "cecom"].includes(role) ? "" : "none";
  }

  const isMonday = new Date().getDay() === 1;
  if (isMonday && ["admin", "cecom", "operator", "supervisor", "coordinator"].includes(role)) {
    $("alarmBanner")?.classList.add("show");
  }
}

async function loadCatalogs() {
  const [{ data: regions }, { data: stores }] = await Promise.all([
    sb.from("regions").select("*").order("id"),
    sb.from("stores").select("*").order("name"),
  ]);
  state.regions = regions || [];
  state.stores = stores || [];

  const role = state.profile.role;
  if (["admin", "cecom"].includes(role)) {
    state.visibleStores = [...state.stores];
  } else if (role === "coordinator") {
    state.visibleStores = state.stores.filter((s) => s.region_id === state.profile.region_id);
  } else {
    state.visibleStores = state.stores.filter((s) => s.id === state.profile.store_id);
  }

  populateSelects();
}

function populateSelects() {
  const regionOptions =
    `<option value="">Todas</option>` +
    state.regions.map((r) => `<option value="${r.id}">${r.name}</option>`).join("");

  ["dashboardRegion", "regionFilter", "scheduleRegionFilter", "newRegion"].forEach((id) => {
    const el = $(id);
    if (el) el.innerHTML = regionOptions;
  });

  const storeOptionsAll =
    `<option value="">Todas</option>` +
    state.visibleStores.map((s) => `<option value="${s.id}">${s.name}</option>`).join("");

  const storeOptionsReq = state.visibleStores
    .map((s) => `<option value="${s.id}">${s.name}</option>`)
    .join("");

  ["dashboardStore", "storeFilter", "scheduleStoreFilter"].forEach((id) => {
    const el = $(id);
    if (el) el.innerHTML = storeOptionsAll;
  });

  ["fuelStore", "shiftStore", "goalStore", "newStore"].forEach((id) => {
    const el = $(id);
    if (el) el.innerHTML = storeOptionsReq;
  });

  const newRole = $("newRole");
  if (newRole) {
    let roles = [];
    if (state.profile.role === "admin") roles = ["cecom", "coordinator", "supervisor", "operator"];
    else if (state.profile.role === "coordinator") roles = ["supervisor", "operator"];
    else if (state.profile.role === "supervisor") roles = ["operator"];
    newRole.innerHTML = roles.map((r) => `<option value="${r}">${ROLE_LABELS[r]}</option>`).join("");
  }

  updateFuelCapacityDisplay();
}

function getSelectedFuelStore() {
  const storeId = Number($("fuelStore")?.value);
  return state.visibleStores.find((s) => s.id === storeId) || state.visibleStores[0] || null;
}

function updateFuelCapacityDisplay() {
  const store = getSelectedFuelStore();
  if (!store) return;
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
  if (!["admin", "coordinator", "supervisor"].includes(state.profile.role)) return;
  const { data, error } = await sb
    .from("profiles")
    .select("id, username, full_name, role, region_id, store_id, active")
    .order("created_at", { ascending: false });

  if (error) {
    showToast("Error cargando usuarios: " + error.message);
    return;
  }

  state.profiles = data || [];
  const tbody = $("usersTable");
  if (!tbody) return;

  tbody.innerHTML = state.profiles
    .map(
      (u) => `
      <tr>
        <td><strong>${u.username}</strong></td>
        <td>${u.full_name}</td>
        <td>${ROLE_LABELS[u.role] || u.role}</td>
        <td><span class="status-tag ${u.active ? "success" : ""}">${u.active ? "Activo" : "Bloqueado"}</span></td>
        <td>
          ${
            u.id === state.profile.id
              ? "<small>Tu cuenta</small>"
              : `<button class="button button-soft" data-toggle-user="${u.id}" data-active="${u.active ? "0" : "1"}">${
                  u.active ? "Bloquear" : "Activar"
                }</button>`
          }
        </td>
      </tr>`
    )
    .join("");

  tbody.querySelectorAll("[data-toggle-user]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target_user_id = btn.getAttribute("data-toggle-user");
      const active = btn.getAttribute("data-active") === "1";
      const accessToken = await getValidAccessToken();
      if (!accessToken) {
        return showToast("Sesión expirada. Haz Salir y vuelve a iniciar sesión.");
      }

      const { data: fnData, error: fnErr } = await sb.functions.invoke("manage-users", {
        body: { action: "toggle_active", target_user_id, active },
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (fnErr || fnData?.error) return showToast("Error: " + (fnData?.error || fnErr?.message));
      showToast(active ? "Usuario reactivado" : "Usuario bloqueado");
      loadUsers();
    });
  });
}

async function loadFuelLogs() {
  const tbody = $("fuelTable");
  if (!tbody) return;
  const { data, error } = await sb.from("fuel_reports").select("*").limit(50);
  if (error) {
    console.warn("fuel_reports no disponible:", error.message);
    state.fuelLogs = [];
  } else {
    state.fuelLogs = data || [];
  }

  tbody.innerHTML = state.visibleStores
    .filter((s) => (s.name || "").toLowerCase() !== "el marqués" && (s.name || "").toLowerCase() !== "el marques")
    .map((store) => {
      const last = state.fuelLogs.find((f) => f.store_id === store.id);
      const total = Number(store.internal_tank_l ?? 0) + Number(store.external_tank_l ?? 0);
      const avail = last ? Number(last.available_liters ?? last.available_l ?? 0) : null;
      const pct = total > 0 && avail !== null ? Math.round((avail / total) * 100) : null;
      return `
        <tr>
          <td><strong>${store.name}</strong></td>
          <td>${avail !== null ? `${formatNum(avail)} L` : "Sin reporte"}</td>
          <td>${pct !== null ? `${pct}%` : "—"}</td>
          <td><span class="status-tag ${pct !== null && pct >= 25 ? "success" : ""}">${
            pct === null ? "Pendiente" : pct < 25 ? "Bajo" : "Al día"
          }</span></td>
        </tr>`;
    })
    .join("");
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

window.refreshDashboardIndicators = async () => {
  const { data: tpls } = await sb
    .from("form_templates")
    .select("id, code")
    .in("code", ["CLI-CNT", "HUR-REG", "ARQ-PMV"]);

  if (!tpls?.length) return;
  const idByCode = Object.fromEntries(tpls.map((t) => [t.code, t.id]));
  const ids = Object.values(idByCode).filter(Boolean);

  const { data: subs } = await sb
    .from("form_submissions")
    .select("template_id, store_id, status, answers_json")
    .in("template_id", ids)
    .limit(300);

  const rows = subs || [];
  const storeMap = new Map((state.stores || []).map((s) => [Number(s.id), s.name]));

  const cliLatest = new Map();
  rows
    .filter((r) => r.template_id === idByCode["CLI-CNT"])
    .forEach((r) => {
      const sid = Number(r.store_id);
      if (!cliLatest.has(sid)) cliLatest.set(sid, r.answers_json || {});
    });

  let totalClientes = 0;
  cliLatest.forEach((ans) => {
    const nums = Object.entries(ans || {})
      .filter(([k, v]) => {
        const kl = k.toLowerCase();
        return (
          typeof v === "number" ||
          (!Number.isNaN(Number(v)) && v !== "" && !kl.includes("obs") && !kl.includes("operador"))
        );
      })
      .map(([, v]) => Number(v || 0));
    totalClientes += nums.slice(0, 5).reduce((a, b) => a + b, 0);
  });

  const totalTiendas = state.visibleStores?.length || state.stores?.length || 24;
  if ($("dashTotal")) $("dashTotal").textContent = formatNum(totalClientes);
  if ($("dashCoverage")) $("dashCoverage").textContent = `${cliLatest.size} / ${totalTiendas}`;

  const arqRows = rows.filter((r) => r.template_id === idByCode["ARQ-PMV"]);
  const arqOpen = arqRows.filter((r) => r.status === "abierto");
  const lastArq = arqRows[0];

  if ($("dashArqOpen")) $("dashArqOpen").textContent = `${arqOpen.length}`;
  if ($("dashArqLastStore")) {
    $("dashArqLastStore").textContent = lastArq
      ? storeMap.get(Number(lastArq.store_id)) || `Tienda ${lastArq.store_id}`
      : "Sin arqueo";
  }
  if ($("dashArqStatus")) {
    $("dashArqStatus").textContent = arqOpen.length === 0 ? "Visual al día" : `${arqOpen.length} en visual`;
  }
};

let bootstrapping = false;

async function bootstrapSession(session) {
  if (bootstrapping) return;
  bootstrapping = true;
  try {
    if (!session) {
      $("authOverlay")?.classList.remove("hidden");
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
          : "Perfil inactivo o sin permisos.";
      }
      $("authOverlay")?.classList.remove("hidden");
      return;
    }

    state.profile = profile;
    $("authOverlay")?.classList.add("hidden");
    applyRolePermissions();
    await loadCatalogs();
    await Promise.all([loadUsers(), loadFuelLogs(), window.refreshDashboardIndicators()]);
    subscribeAlarms();

    if (typeof window.initDynamicFormatsModule === "function") {
      await window.initDynamicFormatsModule();
    }
    if (typeof window.refreshValijasModule === "function") {
      await window.refreshValijasModule();
    }
    if (typeof window.refreshArqueosModule === "function") {
      await window.refreshArqueosModule();
    }
    if (typeof window.refreshRondasModule === "function") {
      window.refreshRondasModule();
    }
  } finally {
    bootstrapping = false;
  }
}

function bindEvents() {
  document.querySelectorAll(".nav-link").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchPage(btn.dataset.page, btn.dataset.template || "");
    });
  });
  document.querySelectorAll("[data-go]").forEach((btn) => {
    btn.addEventListener("click", () => switchPage(btn.dataset.go));
  });

  $("menuToggle")?.addEventListener("click", () => document.body.classList.toggle("menu-open"));
  $("scrim")?.addEventListener("click", () => document.body.classList.remove("menu-open"));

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

  $("logoutBtn")?.addEventListener("click", async () => {
    stopAlarmUI();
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
      created_by: state.profile.id,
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

  $("createUserForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const accessToken = await getValidAccessToken();
    if (!accessToken) {
      return showToast("Sesión expirada. Haz Salir y vuelve a iniciar sesión.");
    }

    const payload = {
      action: "create",
      username: $("newUsername").value.trim(),
      full_name: $("newFullName").value.trim(),
      password: $("newPassword").value,
      role: $("newRole").value,
      region_id: $("newRegion").value ? Number($("newRegion").value) : null,
      store_id: $("newStore").value ? Number($("newStore").value) : null,
    };

    const { data, error } = await sb.functions.invoke("manage-users", {
      body: payload,
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (error || data?.error) {
      return showToast("Error: " + (data?.error || error?.message));
    }
    showToast(`Usuario ${payload.username} creado.`);
    $("createUserForm").reset();
    loadUsers();
  });

  if ($("dashboardDate")) $("dashboardDate").value = todayISO();
  if ($("scheduleViewDate")) $("scheduleViewDate").value = todayISO();
  if ($("shiftDate")) $("shiftDate").value = todayISO();
}

/* === MÓDULO DINÁMICO: FORMATOS OPERATIVOS (SUPABASE) === */
(() => {
  const TARGET_CODES = ["CLI-CNT", "HUR-REG", "CON-REG"];
  let templatesCache = [];
  let activeCode = "CLI-CNT";
  let storesCache = [];

  function setStatusNotice(msg, isError = false) {
    const metaEl = document.getElementById("activeTemplateMeta");
    let notice = document.getElementById("dynStatusNotice");
    if (!notice && metaEl && metaEl.parentElement) {
      notice = document.createElement("div");
      notice.id = "dynStatusNotice";
      notice.style.cssText = "margin-top:6px;padding:8px 10px;border-radius:8px;font-size:12px;";
      metaEl.parentElement.appendChild(notice);
    }
    if (notice) {
      notice.style.background = isError ? "#fdecec" : "#eef6f7";
      notice.style.color = isError ? "#991b1b" : "#103b46";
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

    const fields = parseSchema(tpl.schema_json);
    if (!fields.length) {
      container.innerHTML = '<p style="font-size:13px;color:#556b72;">Este formato no tiene campos configurados.</p>';
      return;
    }

    container.innerHTML = fields
      .map((f, idx) => {
        const isMidnightOpt = isMidnightOptionalField(tpl.code, f, idx, fields.length);
        const req = isMidnightOpt ? "" : "required";
        const defVal =
          f.default !== undefined && f.default !== null
            ? `value="${f.default}"`
            : isMidnightOpt && f.type === "number"
            ? 'value="0"'
            : "";
        const step = f.type === "number" ? 'step="any"' : "";
        const inputType = f.type === "time" ? "time" : f.type === "number" ? "number" : "text";
        const labelText = getMilitaryLabel(tpl.code, f, idx, fields.length);

        if (f.type === "select") {
          return `
            <label class="field-label">
              <span>${(f.label || f.key).toUpperCase()}</span>
              <select name="${f.key}" required>
                <option value="Retiro Parcial">Retiro Parcial</option>
                <option value="Cierre Valija">Cierre Valija</option>
              </select>
            </label>`;
        }
        return `
          <label class="field-label">
            <span>${labelText}</span>
            <input type="${inputType}" name="${f.key}" ${req} ${defVal} ${step} />
          </label>`;
      })
      .join("");
  }

  async function loadStoresSelect() {
    const sel = document.getElementById("dynStoreSelect");
    if (!sel) return;

    const list = Array.isArray(state.visibleStores) && state.visibleStores.length ? state.visibleStores : state.stores;
    if (Array.isArray(list) && list.length) {
      storesCache = list;
    } else {
      const { data, error } = await sb.from("stores").select("id,name,region_id").order("name");
      if (error) {
        setStatusNotice("Error en stores: " + error.message, true);
        return;
      }
      storesCache = data || [];
    }

    sel.innerHTML =
      '<option value="">Selecciona una tienda...</option>' +
      storesCache
        .map((s) => `<option value="${s.id}" data-region="${s.region_id ?? ""}">${s.name}</option>`)
        .join("");
  }

  async function loadClientCountsByStore() {
    const tbody = document.getElementById("cliStoreSummaryTable");
    const meta = document.getElementById("cliSummaryMeta");
    if (!tbody) return;

    const tpl = templatesCache.find((t) => t.code === activeCode) || templatesCache.find((t) => t.code === "CLI-CNT");
    if (!tpl) {
      tbody.innerHTML = '<tr><td colspan="7">Plantilla no disponible.</td></tr>';
      return;
    }

    const { data, error } = await sb
      .from("form_submissions")
      .select("store_id, answers_json")
      .eq("template_id", tpl.id)
      .limit(200);

    if (error) {
      tbody.innerHTML = `<tr><td colspan="7">Error: ${error.message}</td></tr>`;
      return;
    }

    const storeMap = new Map((storesCache || []).map((s) => [Number(s.id), s.name]));
    const latestByStore = new Map();
    (data || []).forEach((row) => {
      const sid = Number(row.store_id);
      if (!latestByStore.has(sid)) latestByStore.set(sid, row.answers_json || {});
    });

    const getCortes = (a) => {
      const vals = Object.entries(a || {})
        .filter(([k, v]) => {
          const kl = k.toLowerCase();
          return (
            typeof v === "number" ||
            (!Number.isNaN(Number(v)) && v !== "" && !kl.includes("obs") && !kl.includes("operador"))
          );
        })
        .map(([, v]) => Number(v || 0));

      const c12 = vals[0] ?? 0;
      const c15 = vals[1] ?? 0;
      const c18 = vals[2] ?? 0;
      const c22 = vals[3] ?? 0;
      const c00 = vals[4] ?? 0;
      const total = c12 + c15 + c18 + c22 + c00;
      return { c12, c15, c18, c22, c00, total };
    };

    const rows = Array.from(latestByStore.entries()).map(([sid, ans]) => ({
      name: storeMap.get(sid) || `Tienda ${sid}`,
      ...getCortes(ans),
    }));

    if (meta) meta.textContent = `${rows.length} tiendas con reporte en ${tpl.code}`;

    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="7">Sin registros en ${tpl.code} aún.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows
      .map(
        (r) => `
        <tr>
          <td><strong>${r.name}</strong></td>
          <td>${formatNum(r.c12)}</td>
          <td>${formatNum(r.c15)}</td>
          <td>${formatNum(r.c18)}</td>
          <td>${formatNum(r.c22)}</td>
          <td>${formatNum(r.c00)}</td>
          <td><strong>${formatNum(r.total)}</strong></td>
        </tr>`
      )
      .join("");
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
      setStatusNotice(`Conectado · ${templatesCache.length} formatos cargados.`);
      await loadClientCountsByStore();
    } else {
      setStatusNotice("No se encontraron plantillas activas en form_templates.", true);
    }
  }

  function bindDynamicEvents() {
    document.querySelectorAll("#formatSelectorPills .format-pill").forEach((btn) => {
      btn.addEventListener("click", async () => {
        document.querySelectorAll("#formatSelectorPills .format-pill").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        activeCode = btn.dataset.code;
        setActiveNav("registros", activeCode);
        const tpl = templatesCache.find((t) => t.code === activeCode);
        if (tpl) {
          renderFields(tpl);
          await loadClientCountsByStore();
        }
      });
    });

    document.querySelectorAll(".nav-link[data-template]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const code = btn.dataset.template;
        activeCode = code;
        setActiveNav("registros", code);
        const pill = document.querySelector(`#formatSelectorPills .format-pill[data-code="${code}"]`);
        if (pill) {
          document.querySelectorAll("#formatSelectorPills .format-pill").forEach((b) => b.classList.remove("active"));
          pill.classList.add("active");
        }
        const tpl = templatesCache.find((t) => t.code === code);
        if (tpl) {
          renderFields(tpl);
          await loadClientCountsByStore();
        }
      });
    });

    const refreshBtn = document.getElementById("refreshTemplatesBtn");
    if (refreshBtn) {
      refreshBtn.addEventListener("click", async () => {
        await loadStoresSelect();
        await loadTemplatesAndKpis();
        await window.refreshDashboardIndicators();
        showToast("Formatos y resumen actualizados.");
      });
    }

    const form = document.getElementById("dynamicFormSubmission");
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const tpl = templatesCache.find((t) => t.code === activeCode);
        const storeSel = document.getElementById("dynStoreSelect");
        if (!tpl || !storeSel?.value) {
          setStatusNotice("Selecciona una tienda antes de guardar.", true);
          return;
        }

        const storeId = Number(storeSel.value);
        const regionRaw = storeSel.selectedOptions[0]?.dataset.region;
        const regionId = regionRaw !== "" && regionRaw !== undefined ? Number(regionRaw) : null;
        const fields = parseSchema(tpl.schema_json);
        const fd = new FormData(form);
        const answers = { registrado_por: getActorName() };

        fields.forEach((f) => {
          const raw = fd.get(f.key);
          answers[f.key] = f.type === "number" ? (raw === "" || raw === null ? 0 : Number(raw)) : raw ?? "";
        });

        const userId = state.profile?.id || null;
        const { error } = await sb.from("form_submissions").insert({
          template_id: tpl.id,
          region_id: regionId,
          store_id: storeId,
          submitted_by: userId,
          status: "submitted",
          answers_json: answers,
        });

        if (error) {
          setStatusNotice("Error al guardar: " + error.message, true);
          return;
        }

        form.reset();
        renderFields(tpl);
        await Promise.all([loadClientCountsByStore(), window.refreshDashboardIndicators()]);
        showToast("Registro guardado en Supabase.");
      });
    }
  }

  window.initDynamicFormatsModule = async () => {
    await loadStoresSelect();
    await loadTemplatesAndKpis();
  };

  document.addEventListener("DOMContentLoaded", () => {
    bindDynamicEvents();
  });
})();

/* === MÓDULO ARQUEOS Y PAGO MÓVIL (RECEPCIÓN + VISUAL / CONCILIACIÓN) === */
(() => {
  let arqueosCache = [];
  let arqTemplateId = null;

  const fmt = (usd, bs) => `$${Number(usd || 0).toFixed(2)} / Bs ${Number(bs || 0).toFixed(2)}`;

  async function ensureArqTemplate() {
    if (arqTemplateId) return arqTemplateId;
    const { data } = await sb.from("form_templates").select("id").eq("code", "ARQ-PMV").maybeSingle();
    arqTemplateId = data?.id || null;
    return arqTemplateId;
  }

  function fillArqStores() {
    const sel = document.getElementById("arqStore");
    if (!sel) return;
    const list = state.visibleStores?.length ? state.visibleStores : state.stores || [];
    sel.innerHTML = list.map((s) => `<option value="${s.id}" data-region="${s.region_id ?? ""}">${s.name}</option>`).join("");
  }

  function setArqueoTab(tabName) {
    const isVisual = tabName === "visual";
    document.querySelectorAll("#arqueoTabs [data-arqueo-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.arqueoTab === (isVisual ? "visual" : "recepcion"));
    });
    const recPanel = document.getElementById("arqueoTabRecepcion");
    const visPanel = document.getElementById("arqueoTabVisual");
    if (recPanel) recPanel.style.display = isVisual ? "none" : "";
    if (visPanel) visPanel.style.display = isVisual ? "" : "none";
  }

  function updateDiffPreview() {
    const id = document.getElementById("arqPendingSelect")?.value;
    const row = arqueosCache.find((v) => String(v.id) === String(id));
    const preview = document.getElementById("arqDiffPreview");
    if (!preview || !row) {
      if (preview) preview.textContent = "";
      return;
    }
    const a = row.answers_json || {};
    const dUsd = Number(document.getElementById("arqCloseUsd").value || 0) - Number(a.init_usd || 0);
    const dBs = Number(document.getElementById("arqCloseBs").value || 0) - Number(a.init_bs || 0);
    const ok = Math.abs(dUsd) < 0.01 && Math.abs(dBs) < 0.01;
    preview.style.color = ok ? "#0e6b4f" : "#b42318";
    preview.textContent = ok
      ? "CONCILIADO: Diferencia $0.00 / Bs 0.00"
      : `DESCUADRE EN VISUAL: Diferencia $${dUsd.toFixed(2)} / Bs ${dBs.toFixed(2)}`;
  }

  async function loadArqueos() {
    const tplId = await ensureArqTemplate();
    const tbody = document.getElementById("arqueosHistoryTable");
    const pendingSel = document.getElementById("arqPendingSelect");
    if (!tplId) {
      if (tbody) tbody.innerHTML = '<tr><td colspan="6">No se encontró la plantilla ARQ-PMV.</td></tr>';
      return;
    }

    const { data, error } = await sb
      .from("form_submissions")
      .select("id, store_id, status, answers_json")
      .eq("template_id", tplId)
      .limit(30);

    if (error) return showToast("Error cargando arqueos: " + error.message);
    arqueosCache = data || [];

    const storeName = (id) => (state.stores || []).find((s) => s.id === id)?.name || `Tienda ${id}`;
    const pendientes = arqueosCache.filter((v) => v.status === "abierto");

    if (pendingSel) {
      pendingSel.innerHTML = pendientes.length
        ? '<option value="">Selecciona un N° de arqueo...</option>' +
          pendientes
            .map((v) => {
              const a = v.answers_json || {};
              const num = a.arqueo_num || a.ref || "Sin N°";
              return `<option value="${v.id}">${num} · ${storeName(v.store_id)} (${fmt(a.init_usd, a.init_bs)})</option>`;
            })
            .join("")
        : '<option value="">No hay arqueos pendientes de visual</option>';
    }

    if (tbody) {
      tbody.innerHTML = arqueosCache.length
        ? arqueosCache
            .map((v) => {
              const a = v.answers_json || {};
              const num = a.arqueo_num || a.ref || "—";
              const fin = a.close_usd !== undefined ? fmt(a.close_usd, a.close_bs) : "—";
              const actor = a.conciliado_por || a.recibido_por || "—";
              const badge =
                v.status === "cuadrado" ? "Conciliado" : v.status === "descuadre" ? "Descuadre" : "Pendiente visual";
              const cls = v.status === "cuadrado" ? "success" : "";
              return `<tr>
              <td><strong>${num}</strong><br><small>${a.ref || ""}</small></td>
              <td>${storeName(v.store_id)}</td>
              <td>${fmt(a.init_usd, a.init_bs)}</td>
              <td>${fin}</td>
              <td><small>${actor}</small></td>
              <td><span class="status-tag ${cls}">${badge}</span></td>
            </tr>`;
            })
            .join("")
        : '<tr><td colspan="6">Sin arqueos registrados aún.</td></tr>';
    }
  }

  function bindArqueos() {
    const tabsWrap = document.getElementById("arqueoTabs");
    if (tabsWrap && !tabsWrap.dataset.bound) {
      tabsWrap.dataset.bound = "1";
      tabsWrap.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-arqueo-tab]");
        if (!btn) return;
        setArqueoTab(btn.dataset.arqueoTab);
      });
    }

    document.getElementById("refreshArqueosBtn")?.addEventListener("click", async () => {
      fillArqStores();
      await Promise.all([loadArqueos(), window.refreshDashboardIndicators()]);
    });

    document.getElementById("arqPendingSelect")?.addEventListener("change", (e) => {
      const row = arqueosCache.find((v) => String(v.id) === String(e.target.value));
      const box = document.getElementById("arqSelectedSummary");
      if (!row) {
        if (box) box.textContent = "Selecciona un arqueo pendiente para ver el monto recibido.";
        return updateDiffPreview();
      }
      const a = row.answers_json || {};
      if (box) box.textContent = `N° ${a.arqueo_num || "—"} · Recibido: ${fmt(a.init_usd, a.init_bs)} · Por: ${a.recibido_por || "—"}`;
      document.getElementById("arqCloseUsd").value = a.init_usd ?? 0;
      document.getElementById("arqCloseBs").value = a.init_bs ?? 0;
      updateDiffPreview();
    });

    document.getElementById("arqCloseUsd")?.addEventListener("input", updateDiffPreview);
    document.getElementById("arqCloseBs")?.addEventListener("input", updateDiffPreview);

    document.getElementById("arqueoRecepcionForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const tplId = await ensureArqTemplate();
      if (!tplId) return showToast("No se encontró la plantilla ARQ-PMV.");
      const sel = document.getElementById("arqStore");
      const store_id = Number(sel.value);
      const region_id = Number(sel.selectedOptions[0]?.dataset.region) || null;
      const answers_json = {
        arqueo_num: document.getElementById("arqNumero").value.trim(),
        ref: document.getElementById("arqRef").value.trim(),
        init_usd: Number(document.getElementById("arqInitUsd").value || 0),
        init_bs: Number(document.getElementById("arqInitBs").value || 0),
        recibido_por: getActorName(),
        obs_open: document.getElementById("arqObsOpen").value.trim(),
        open_at: new Date().toISOString(),
      };
      const { error } = await sb.from("form_submissions").insert({
        template_id: tplId,
        region_id,
        store_id,
        submitted_by: state.profile?.id || null,
        status: "abierto",
        answers_json,
      });
      if (error) return showToast("Error: " + error.message);
      e.target.reset();
      showToast("Arqueo recibido (Pendiente visual).");
      await Promise.all([loadArqueos(), window.refreshDashboardIndicators()]);
    });

    document.getElementById("arqueoVisualForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = document.getElementById("arqPendingSelect").value;
      const row = arqueosCache.find((v) => String(v.id) === String(id));
      if (!row) return showToast("Selecciona un arqueo pendiente de visual.");

      const a = { ...(row.answers_json || {}) };
      const closeUsd = Number(document.getElementById("arqCloseUsd").value || 0);
      const closeBs = Number(document.getElementById("arqCloseBs").value || 0);
      const diffUsd = Number((closeUsd - Number(a.init_usd || 0)).toFixed(2));
      const diffBs = Number((closeBs - Number(a.init_bs || 0)).toFixed(2));
      const ok = Math.abs(diffUsd) < 0.01 && Math.abs(diffBs) < 0.01;

      const updated = {
        ...a,
        close_usd: closeUsd,
        close_bs: closeBs,
        diff_usd: diffUsd,
        diff_bs: diffBs,
        conciliado_por: getActorName(),
        obs_close: document.getElementById("arqObsClose").value.trim(),
        close_at: new Date().toISOString(),
      };

      const { error } = await sb
        .from("form_submissions")
        .update({ status: ok ? "cuadrado" : "descuadre", answers_json: updated })
        .eq("id", row.id);

      if (error) return showToast("Error al registrar visual: " + error.message);
      e.target.reset();
      document.getElementById("arqDiffPreview").textContent = "";
      showToast(ok ? "Arqueo conciliado correctamente." : "Arqueo registrado con DESCUADRE.");
      await Promise.all([loadArqueos(), window.refreshDashboardIndicators()]);
    });

    document.querySelector('.nav-link[data-page="arqueos"]')?.addEventListener("click", () => {
      fillArqStores();
      loadArqueos();
    });
  }

  window.refreshArqueosModule = async () => {
    fillArqStores();
    await loadArqueos();
  };

  document.addEventListener("DOMContentLoaded", bindArqueos);
})();

/* === MÓDULO CONTROL DE VALIJAS (2 PASOS: RETIRO CON SUPERVISOR DE USUARIOS + ENTREGA) === */
(() => {
  let valijasCache = [];
  let valTemplateId = null;

  const fmt = (usd, bs) => `$${Number(usd || 0).toFixed(2)} / Bs ${Number(bs || 0).toFixed(2)}`;

  async function ensureValTemplate() {
    if (valTemplateId) return valTemplateId;
    const { data } = await sb.from("form_templates").select("id").eq("code", "VAL-CTL").maybeSingle();
    valTemplateId = data?.id || null;
    return valTemplateId;
  }

  async function ensureSupervisorProfiles() {
    if (Array.isArray(state.profiles) && state.profiles.length) return state.profiles;
    const { data } = await sb
      .from("profiles")
      .select("id, username, full_name, role, store_id, active")
      .eq("active", true);
    state.profiles = data || [];
    return state.profiles;
  }

  async function fillValSupervisors() {
    const sel = document.getElementById("valSupervisorSelect");
    if (!sel) return;
    const allProfiles = await ensureSupervisorProfiles();
    const storeId = Number(document.getElementById("valStore")?.value || 0);

    let candidates = allProfiles.filter((p) => p.active !== false && p.role === "supervisor");
    if (storeId) {
      const sameStore = candidates.filter((p) => Number(p.store_id) === storeId);
      if (sameStore.length) candidates = sameStore;
    }
    if (!candidates.length && state.profile) {
      candidates = [state.profile];
    }

    sel.innerHTML = candidates
      .map((p) => {
        const label = p.full_name || p.username || "Supervisor";
        return `<option value="${p.id}" data-name="${label}">${label}</option>`;
      })
      .join("");
  }

  function fillValStores() {
    const sel = document.getElementById("valStore");
    if (!sel) return;
    const list = state.visibleStores?.length ? state.visibleStores : state.stores || [];
    sel.innerHTML = list.map((s) => `<option value="${s.id}" data-region="${s.region_id ?? ""}">${s.name}</option>`).join("");
  }

  function updateDiffPreview() {
    const id = document.getElementById("valPendingSelect")?.value;
    const row = valijasCache.find((v) => String(v.id) === String(id));
    const preview = document.getElementById("valDiffPreview");
    if (!preview || !row) {
      if (preview) preview.textContent = "";
      return;
    }
    const a = row.answers_json || {};
    const dUsd = Number(document.getElementById("valEntregaUsd").value || 0) - Number(a.retiro_usd || 0);
    const dBs = Number(document.getElementById("valEntregaBs").value || 0) - Number(a.retiro_bs || 0);
    const ok = Math.abs(dUsd) < 0.01 && Math.abs(dBs) < 0.01;
    preview.style.color = ok ? "#0e6b4f" : "#b42318";
    preview.textContent = ok
      ? "CUADRADA: Diferencia $0.00 / Bs 0.00"
      : `DESCUADRE: Diferencia $${dUsd.toFixed(2)} / Bs ${dBs.toFixed(2)}`;
  }

  async function loadValijas() {
    const tplId = await ensureValTemplate();
    const tbody = document.getElementById("valijasHistoryTable");
    const pendingSel = document.getElementById("valPendingSelect");
    if (!tplId) {
      if (tbody) tbody.innerHTML = '<tr><td colspan="6">No se encontró la plantilla VAL-CTL.</td></tr>';
      return;
    }

    const { data, error } = await sb
      .from("form_submissions")
      .select("id, store_id, status, answers_json")
      .eq("template_id", tplId)
      .limit(30);

    if (error) return showToast("Error cargando valijas: " + error.message);
    valijasCache = data || [];

    const storeName = (id) => (state.stores || []).find((s) => s.id === id)?.name || `Tienda ${id}`;
    const pendientes = valijasCache.filter((v) => v.status === "en_transito");

    if (pendingSel) {
      pendingSel.innerHTML = pendientes.length
        ? '<option value="">Selecciona una valija...</option>' +
          pendientes
            .map((v) => {
              const a = v.answers_json || {};
              return `<option value="${v.id}">${a.precinto || "Sin precinto"} · ${storeName(v.store_id)} (${fmt(a.retiro_usd, a.retiro_bs)})</option>`;
            })
            .join("")
        : '<option value="">No hay valijas en tránsito</option>';
    }

    if (tbody) {
      tbody.innerHTML = valijasCache.length
        ? valijasCache
            .map((v) => {
              const a = v.answers_json || {};
              const ent = a.entrega_usd !== undefined ? fmt(a.entrega_usd, a.entrega_bs) : "—";
              const sup = a.supervisor_entrega || "—";
              const actor = a.recibido_por || a.retirado_por || "—";
              const badge = v.status === "cuadrada" ? "Cuadrada" : v.status === "descuadre" ? "Descuadre" : "En tránsito";
              const cls = v.status === "cuadrada" ? "success" : "";
              return `<tr>
              <td><strong>${a.precinto || "—"}</strong></td>
              <td>${storeName(v.store_id)}</td>
              <td>${fmt(a.retiro_usd, a.retiro_bs)}</td>
              <td>${ent}</td>
              <td><small>Sup: ${sup}<br>Reg: ${actor}</small></td>
              <td><span class="status-tag ${cls}">${badge}</span></td>
            </tr>`;
            })
            .join("")
        : '<tr><td colspan="6">Sin valijas registradas aún.</td></tr>';
    }
  }

  function bindValijas() {
    document.querySelectorAll("#valijaTabs [data-valija-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#valijaTabs [data-valija-tab]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const isRetiro = btn.dataset.valijaTab === "retiro";
        document.getElementById("valijaTabRetiro").style.display = isRetiro ? "" : "none";
        document.getElementById("valijaTabEntrega").style.display = isRetiro ? "none" : "";
      });
    });

    document.getElementById("valStore")?.addEventListener("change", fillValSupervisors);

    document.getElementById("refreshValijasBtn")?.addEventListener("click", async () => {
      fillValStores();
      await fillValSupervisors();
      loadValijas();
    });

    document.getElementById("valPendingSelect")?.addEventListener("change", (e) => {
      const row = valijasCache.find((v) => String(v.id) === String(e.target.value));
      const box = document.getElementById("valSelectedSummary");
      if (!row) {
        if (box) box.textContent = "Selecciona una valija pendiente para ver el monto retirado.";
        return updateDiffPreview();
      }
      const a = row.answers_json || {};
      if (box) {
        box.textContent = `Retirado: ${fmt(a.retiro_usd, a.retiro_bs)} · Supervisor: ${a.supervisor_entrega || "—"} · Reg: ${a.retirado_por || "—"}`;
      }
      document.getElementById("valEntregaUsd").value = a.retiro_usd ?? 0;
      document.getElementById("valEntregaBs").value = a.retiro_bs ?? 0;
      updateDiffPreview();
    });

    document.getElementById("valEntregaUsd")?.addEventListener("input", updateDiffPreview);
    document.getElementById("valEntregaBs")?.addEventListener("input", updateDiffPreview);

    document.getElementById("valijaRetiroForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const tplId = await ensureValTemplate();
      const sel = document.getElementById("valStore");
      const supSel = document.getElementById("valSupervisorSelect");
      const store_id = Number(sel.value);
      const region_id = Number(sel.selectedOptions[0]?.dataset.region) || null;
      const supervisorEntrega = supSel?.selectedOptions[0]?.dataset.name || supSel?.selectedOptions[0]?.textContent || getActorName();

      const answers_json = {
        precinto: document.getElementById("valPrecinto").value.trim(),
        retiro_usd: Number(document.getElementById("valRetiroUsd").value || 0),
        retiro_bs: Number(document.getElementById("valRetiroBs").value || 0),
        supervisor_entrega: supervisorEntrega,
        supervisor_entrega_id: supSel?.value || null,
        retirado_por: getActorName(),
        retiro_obs: document.getElementById("valRetiroObs").value.trim(),
        retiro_at: new Date().toISOString(),
      };
      const { error } = await sb.from("form_submissions").insert({
        template_id: tplId,
        region_id,
        store_id,
        submitted_by: state.profile?.id || null,
        status: "en_transito",
        answers_json,
      });
      if (error) return showToast("Error: " + error.message);
      e.target.reset();
      await fillValSupervisors();
      showToast("Retiro registrado (En tránsito).");
      loadValijas();
    });

    document.getElementById("valijaEntregaForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = document.getElementById("valPendingSelect").value;
      const row = valijasCache.find((v) => String(v.id) === String(id));
      if (!row) return showToast("Selecciona una valija en tránsito.");

      const a = { ...(row.answers_json || {}) };
      const entUsd = Number(document.getElementById("valEntregaUsd").value || 0);
      const entBs = Number(document.getElementById("valEntregaBs").value || 0);
      const diffUsd = Number((entUsd - Number(a.retiro_usd || 0)).toFixed(2));
      const diffBs = Number((entBs - Number(a.retiro_bs || 0)).toFixed(2));
      const ok = Math.abs(diffUsd) < 0.01 && Math.abs(diffBs) < 0.01;

      const updated = {
        ...a,
        entrega_usd: entUsd,
        entrega_bs: entBs,
        diff_usd: diffUsd,
        diff_bs: diffBs,
        recibido_por: getActorName(),
        entrega_obs: document.getElementById("valEntregaObs").value.trim(),
        entrega_at: new Date().toISOString(),
      };

      const { error } = await sb
        .from("form_submissions")
        .update({ status: ok ? "cuadrada" : "descuadre", answers_json: updated })
        .eq("id", row.id);

      if (error) return showToast("Error al confirmar entrega: " + error.message);
      e.target.reset();
      document.getElementById("valDiffPreview").textContent = "";
      showToast(ok ? "Valija cuadrada correctamente." : "Valija guardada con DESCUADRE.");
      loadValijas();
    });

    document.querySelector('.nav-link[data-page="valijas"]')?.addEventListener("click", async () => {
      fillValStores();
      await fillValSupervisors();
      loadValijas();
    });
  }

  window.refreshValijasModule = async () => {
    fillValStores();
    await fillValSupervisors();
    await loadValijas();
  };

  document.addEventListener("DOMContentLoaded", bindValijas);
})();

/* === MÓDULO RONDA PERIMETRAL (EVIDENCIA FOTOGRÁFICA EXTERNA) === */
(() => {
  const BUCKET = "evidencias-rondas";
  const localRondas = [];
  let pendingFiles = [];

  function fillRondaStores() {
    const sel = document.getElementById("rondaStore");
    if (!sel) return;
    const list = state.visibleStores?.length ? state.visibleStores : state.stores || [];
    sel.innerHTML = list.map((s) => `<option value="${s.id}">${s.name}</option>`).join("");
  }

  function renderRondaTable() {
    const tbody = document.getElementById("rondaTable");
    if (!tbody) return;
    if (!localRondas.length) {
      tbody.innerHTML = '<tr><td colspan="4">Sin rondas registradas aún.</td></tr>';
      return;
    }
    const storeName = (id) => (state.stores || []).find((s) => String(s.id) === String(id))?.name || `Tienda ${id}`;
    tbody.innerHTML = localRondas
      .map((r) => {
        const thumbs = (r.urls || [])
          .slice(0, 3)
          .map((u) => `<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="Evidencia" style="width:38px;height:38px;object-fit:cover;border-radius:6px;margin-right:4px" /></a>`)
          .join("");
        const badge = r.status === "sin_novedad" ? "Sin novedad" : "Con novedad";
        const cls = r.status === "sin_novedad" ? "success" : "";
        return `<tr>
          <td><strong>${storeName(r.store_id)}</strong></td>
          <td><small>${r.actor}</small></td>
          <td><span class="status-tag ${cls}">${badge}</span></td>
          <td>${thumbs || `${r.count} foto(s)`}</td>
        </tr>`;
      })
      .join("");
  }

  function bindRondas() {
    const input = document.getElementById("rondaPhotos");
    const preview = document.getElementById("rondaPreviewGrid");
    const form = document.getElementById("rondaExternaForm");
    if (!form || form.dataset.bound) return;
    form.dataset.bound = "1";

    document.querySelector('.nav-link[data-page="pernocta"]')?.addEventListener("click", () => {
      fillRondaStores();
      renderRondaTable();
    });

    input?.addEventListener("change", () => {
      pendingFiles = Array.from(input.files || []);
      if (!preview) return;
      preview.innerHTML = pendingFiles
        .map((file) => {
          const url = URL.createObjectURL(file);
          return `<img src="${url}" alt="${file.name}" style="width:100%;height:76px;object-fit:cover;border-radius:8px;border:1px solid #cbd5d8" />`;
        })
        .join("");
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!pendingFiles.length) return showToast("Selecciona al menos una foto externa.");

      const store_id = document.getElementById("rondaStore").value;
      const actor = getActorName();
      const status = document.getElementById("rondaStatus").value;
      const notes = document.getElementById("rondaNotes").value.trim();
      const urls = [];
      let uploadedToStorage = false;

      for (const file of pendingFiles) {
        const path = `${store_id}/${Date.now()}_${file.name.replace(/\s+/g, "_")}`;
        const { error: upErr } = await sb.storage.from(BUCKET).upload(path, file, { upsert: false });
        if (!upErr) {
          uploadedToStorage = true;
          const { data: pub } = sb.storage.from(BUCKET).getPublicUrl(path);
          if (pub?.publicUrl) urls.push(pub.publicUrl);
        } else {
          urls.push(URL.createObjectURL(file));
        }
      }

      localRondas.unshift({
        store_id,
        actor,
        status,
        notes,
        count: pendingFiles.length,
        urls,
      });

      form.reset();
      pendingFiles = [];
      if (preview) preview.innerHTML = "";
      renderRondaTable();
      showToast(
        uploadedToStorage
          ? "Ronda perimetral guardada con evidencias."
          : "Ronda cargada en vista previa (crea el bucket evidencias-rondas en Supabase para persistencia)."
      );
    });
  }

  window.refreshRondasModule = () => {
    fillRondaStores();
    renderRondaTable();
  };

  document.addEventListener("DOMContentLoaded", bindRondas);
})();

sb.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") {
    state.user = null;
    state.profile = null;
    $("authOverlay")?.classList.remove("hidden");
  } else if (session && !state.profile) {
    bootstrapSession(session);
  }
});

document.addEventListener("DOMContentLoaded", async () => {
  updateLiveClock();
  setInterval(updateLiveClock, 1000);
  bindEvents();
  const { data } = await sb.auth.getSession();
  await bootstrapSession(data.session);
});
