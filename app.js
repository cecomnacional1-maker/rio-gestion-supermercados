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
  schedulePositions: [],
  scheduleShifts: [],
  scheduleStaff: [],
  scheduleAssignments: [],
  bcvRate: Number(localStorage.getItem("rio_bcv_rate") || 0),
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

const DEFAULT_POSITIONS = ["Supervisor PCP", "Operador CECOM", "Inspector PCP"];
const DEFAULT_SHIFT_NAMES = ["Apertura", "Cierre", "Intermedio"];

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

  const res = await fetch(`${SUPABASE_URL}/functions/v1/manage-users`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": SUPABASE_ANON_KEY,
      "Authorization": `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });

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
  if (pageId === "dashboard" && typeof window.refreshDashboardIndicators === "function") {
    window.refreshDashboardIndicators();
  }
}

function canEditSchedule() {
  return ["admin", "coordinator", "supervisor"].includes(state.profile?.role);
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
    schedAdmin.style.display = canEditSchedule() ? "" : "none";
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
  if (["admin", "cecom"].includes(role)) {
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
  populateSelects();
}

function getStoresForRegion(regionId = "") {
  if (!regionId) return state.visibleStores;
  return state.visibleStores.filter(
    (store) => String(store.region_id) === String(regionId)
  );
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

function populateSelects() {
  const isNational = ["admin", "cecom"].includes(state.profile?.role);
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

  ["dashboardRegion", "regionFilter", "scheduleRegionFilter", "newRegion"].forEach((id) => {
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

  const storeOptionsReq = state.visibleStores
    .map((s) => `<option value="${s.id}">${s.name}</option>`)
    .join("");

  populateStoreFilter("dashboardStore", "dashboardRegion");
  populateStoreFilter("storeFilter", "regionFilter");
  populateStoreFilter("scheduleStoreFilter", "scheduleRegionFilter");

  ["fuelStore", "staffStoreSelect", "cfStore", "newStore"].forEach((id) => {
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
  const shifts = getAvailableShifts();

  const posSelect = $("staffPositionSelect");
  if (posSelect) {
    posSelect.innerHTML = positions
      .map((p) => `<option value="${p.id}">${p.name}</option>`)
      .join("");
  }

  const shiftSelect = $("staffShiftSelect");
  if (shiftSelect) {
    shiftSelect.innerHTML =
      shifts.map((sh) => `<option value="${sh.id}">${sh.name}</option>`).join("") +
      `<option value="__LIBRE__">Libre</option>`;
  }
}

function renderScheduleTable() {
  const tbody = $("scheduleTable");
  if (!tbody) return;

  const editable = canEditSchedule();
  const visibleStoreIds = new Set(getFilteredScheduleStores().map((s) => Number(s.id)));
  const storeMap = new Map(state.stores.map((s) => [Number(s.id), s.name]));
  const positions = getAvailablePositions();
  const shifts = getAvailableShifts();

  const posMap = new Map(positions.map((p) => [String(p.id), p.name]));
  const shiftMap = new Map(shifts.map((sh) => [String(sh.id), sh.name]));
  const assignByStaff = new Map(state.scheduleAssignments.map((a) => [Number(a.staff_id), a]));

  const staffRows = state.scheduleStaff.filter((st) => visibleStoreIds.has(Number(st.store_id)));

  let apertura = 0;
  let intermedio = 0;
  let cierre = 0;
  let libre = 0;

  if (!staffRows.length) {
    tbody.innerHTML = '<tr><td colspan="6">Sin personal registrado en este alcance. Agrega una persona arriba.</td></tr>';
  } else {
    tbody.innerHTML = staffRows
      .map((person) => {
        const assign = assignByStaff.get(Number(person.id));
        const shiftName = assign?.is_day_off
          ? "Libre"
          : assign?.shift_id
          ? shiftMap.get(String(assign.shift_id)) || "Turno"
          : "Sin asignar";

        const lower = shiftName.toLowerCase();
        if (person.active) {
          if (lower.includes("apertura")) apertura++;
          else if (lower.includes("intermedio")) intermedio++;
          else if (lower.includes("cierre")) cierre++;
          else libre++;
        }

        const shiftOptions =
          `<option value="">Sin asignar</option>` +
          `<option value="__LIBRE__" ${assign?.is_day_off ? "selected" : ""}>Libre</option>` +
          shifts
            .map(
              (sh) =>
                `<option value="${sh.id}" ${
                  !assign?.is_day_off && String(assign?.shift_id) === String(sh.id) ? "selected" : ""
                }>${sh.name}</option>`
            )
            .join("");

        return `
          <tr>
            <td><strong>${person.full_name}</strong></td>
            <td>${storeMap.get(Number(person.store_id)) || `Tienda ${person.store_id}`}</td>
            <td>${posMap.get(String(person.position_id)) || "—"}</td>
            <td>
              ${
                editable && person.active
                  ? `<select class="sched-shift-select" data-assign-staff="${person.id}" data-assign-store="${person.store_id}">${shiftOptions}</select>`
                  : `<span class="status-tag">${shiftName}</span>`
              }
            </td>
            <td><span class="status-tag ${person.active ? "success" : ""}">${person.active ? "Activo" : "Baja"}</span></td>
            <td>
              ${
                editable
                  ? `<button type="button" class="sched-mini-btn" data-toggle-staff="${person.id}" data-next-active="${person.active ? "0" : "1"}">${
                      person.active ? "Dar de baja" : "Reingresar"
                    }</button>
                     <button type="button" class="sched-mini-btn danger" data-del-staff="${person.id}">Eliminar</button>`
                  : "<small>Solo lectura</small>"
              }
            </td>
          </tr>`;
      })
      .join("");
  }

  if ($("scheduleStaffTotal")) $("scheduleStaffTotal").textContent = String(staffRows.filter((r) => r.active).length);
  if ($("scheduleAperturaCount")) $("scheduleAperturaCount").textContent = String(apertura);
  if ($("scheduleIntermedioCount")) $("scheduleIntermedioCount").textContent = String(intermedio);
  if ($("scheduleCierreLibreCount")) $("scheduleCierreLibreCount").textContent = `${cierre} / ${libre}`;

  tbody.querySelectorAll("[data-assign-staff]").forEach((sel) => {
    sel.addEventListener("change", async () => {
      const staff_id = Number(sel.dataset.assignStaff);
      const store_id = Number(sel.dataset.assignStore);
      const work_date = $("scheduleViewDate")?.value || todayISO();
      const val = sel.value;
      const is_day_off = val === "__LIBRE__";
      const shift_id = !is_day_off && val && !String(val).startsWith("def-") ? Number(val) : null;

      const { error } = await sb.from("schedule_assignments").upsert(
        {
          staff_id,
          store_id,
          work_date,
          shift_id,
          is_day_off,
          updated_by: state.profile?.id || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "staff_id,work_date" }
      );

      if (error) return showToast("Error asignando turno: " + error.message);
      showToast("Turno actualizado.");
      await loadScheduleModule();
    });
  });

  tbody.querySelectorAll("[data-toggle-staff]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = Number(btn.dataset.toggleStaff);
      const active = btn.dataset.nextActive === "1";
      const { error } = await sb.from("schedule_staff").update({ active }).eq("id", id);
      if (error) return showToast("Error actualizando persona: " + error.message);
      showToast(active ? "Persona reingresada." : "Persona dada de baja.");
      await loadScheduleModule();
    });
  });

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

async function loadScheduleModule() {
  const dateVal = $("scheduleViewDate")?.value || todayISO();
  const [{ data: pos }, { data: shifts }, { data: staff }, { data: assigns }] = await Promise.all([
    sb.from("schedule_positions").select("*").eq("active", true).order("name"),
    sb.from("schedule_shifts").select("*").eq("active", true).order("id"),
    sb.from("schedule_staff").select("*").order("full_name"),
    sb.from("schedule_assignments").select("*").eq("work_date", dateVal),
  ]);

  state.schedulePositions = pos || [];
  state.scheduleShifts = shifts || [];
  state.scheduleStaff = staff || [];
  state.scheduleAssignments = assigns || [];

  populateScheduleDropdowns();
  renderScheduleTable();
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
      try {
        await callManageUsers({ action: "toggle_active", target_user_id, active });
        showToast(active ? "Usuario reactivado" : "Usuario bloqueado");
        loadUsers();
      } catch (err) {
        showToast("Error: " + err.message);
      }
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
    .select("store_id, answers_json, created_at")
    .eq("template_id", tpl.id)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    tbody.innerHTML = `<tr><td colspan="5">Error: ${error.message}</td></tr>`;
    return;
  }

  const filtered = (rows || []).filter((r) => visibleIds.has(Number(r.store_id)));
  let totalUsd = 0;
  let totalBs = 0;
  let totalCases = 0;

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="5">Sin registros de control final aún.</td></tr>';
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
            <td>${a.tipo_cierre || "Cierre final"}</td>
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

window.refreshDashboardIndicators = async () => {
  const { data: tpls } = await sb
    .from("form_templates")
    .select("id, code")
    .in("code", ["CLI-CNT", "HUR-REG", "REC-FIN", "ARQ-PMV"]);

  if (!tpls?.length) return;
  const idByCode = Object.fromEntries(tpls.map((t) => [t.code, t.id]));
  const ids = Object.values(idByCode).filter(Boolean);

  const { data: subs } = await sb
    .from("form_submissions")
    .select("template_id, store_id, status, answers_json, created_at")
    .in("template_id", ids)
    .order("created_at", { ascending: false })
    .limit(500);

  const rows = subs || [];
  const storeMap = new Map((state.stores || []).map((s) => [Number(s.id), s.name]));
  const visibleIds = new Set((state.visibleStores || state.stores || []).map((s) => Number(s.id)));

  // 1. Conteo de clientes
  const cliLatest = new Map();
  rows
    .filter((r) => r.template_id === idByCode["CLI-CNT"] && visibleIds.has(Number(r.store_id)))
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

  const totalTiendas = state.visibleStores.length;
  if ($("dashTotal")) $("dashTotal").textContent = formatNum(totalClientes);
  if ($("dashCoverage")) $("dashCoverage").textContent = `${cliLatest.size} / ${totalTiendas}`;

  // 2. Arqueos en visual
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
    await Promise.all([
      loadUsers(),
      loadFuelLogs(),
      loadScheduleModule(),
      loadControlFinalModule(),
      window.refreshDashboardIndicators(),
    ]);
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
      tipo_cierre: $("cfCloseType")?.value || "Cierre de jornada",
      monto_recuperado_bs: bs,
      tasa_bcv: rate,
      monto_recuperado_usd: usd,
      casos_recuperados: Number($("cfCases")?.value || 0),
      observacion: $("cfNotes")?.value?.trim() || "",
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

  $("refreshScheduleBtn")?.addEventListener("click", loadScheduleModule);
  $("scheduleViewDate")?.addEventListener("change", loadScheduleModule);
  $("dashboardRegion")?.addEventListener("change", () =>
    populateStoreFilter("dashboardStore", "dashboardRegion")
  );
  $("regionFilter")?.addEventListener("change", () =>
    populateStoreFilter("storeFilter", "regionFilter")
  );
  $("scheduleRegionFilter")?.addEventListener("change", () => {
    populateStoreFilter("scheduleStoreFilter", "scheduleRegionFilter");
    renderScheduleTable();
  });
  $("newRegion")?.addEventListener("change", () => {
    const select = $("newStore");
    if (!select) return;
    const selectedStoreId = select.value;
    const stores = getStoresForRegion($("newRegion")?.value || "");
    select.innerHTML = stores
      .map((store) => `<option value="${store.id}">${store.name}</option>`)
      .join("");
    if (stores.some((store) => String(store.id) === selectedStoreId)) {
      select.value = selectedStoreId;
    }
  });
  $("scheduleStoreFilter")?.addEventListener("change", renderScheduleTable);

  $("scheduleStaffForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!canEditSchedule()) return showToast("Sin permiso para agregar personal.");
    const full_name = $("staffFullName")?.value.trim();
    const store_id = Number($("staffStoreSelect")?.value || 0);
    const rawPos = $("staffPositionSelect")?.value || "";
    const position_id = rawPos && !String(rawPos).startsWith("def-") ? Number(rawPos) : null;
    const rawShift = $("staffShiftSelect")?.value || "";
    const work_date = $("scheduleViewDate")?.value || todayISO();
    if (!full_name || !store_id) return;

    const { data: createdStaff, error } = await sb
      .from("schedule_staff")
      .insert({ full_name, store_id, position_id, active: true })
      .select("id")
      .single();
    if (error) return showToast("Error agregando persona: " + error.message);

    if (createdStaff?.id && rawShift) {
      const is_day_off = rawShift === "__LIBRE__";
      const shift_id = !is_day_off && !String(rawShift).startsWith("def-shift-") ? Number(rawShift) : null;
      await sb.from("schedule_assignments").upsert(
        {
          staff_id: createdStaff.id,
          store_id,
          work_date,
          shift_id,
          is_day_off,
          updated_by: state.profile?.id || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "staff_id,work_date" }
      );
    }

    showToast(`${full_name} agregado al personal.`);
    $("staffFullName").value = "";
    await loadScheduleModule();
  });

  if ($("dashboardDate")) $("dashboardDate").value = todayISO();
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
          const opts = Array.isArray(f.options) && f.options.length
            ? f.options
            : ["Retiro Parcial", "Cierre Valija"];
          return `
            <label class="field-label">
              <span>${(f.label || f.key).toUpperCase()}</span>
              <select name="${f.key}" required>
                ${opts.map((o) => `<option value="${o}">${o}</option>`).join("")}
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
          const num = Number(v);
          answers[k] = v !== "" && !Number.isNaN(num) && String(num) === String(v).trim() ? num : v;
        }

        const { error } = await sb.from("form_submissions").insert({
          template_id: tpl.id,
          store_id: storeId,
          submitted_by: state.profile?.id || state.user?.id || null,
          status: "enviado",
          answers_json: answers,
        });

        if (error) {
          setStatusNotice("Error guardando reporte: " + error.message, true);
          showToast("Error guardando reporte: " + error.message);
          return;
        }

        showToast(`Reporte ${tpl.code} guardado.`);
        setStatusNotice(`Último envío guardado en ${tpl.code}.`);
        form.reset();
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
