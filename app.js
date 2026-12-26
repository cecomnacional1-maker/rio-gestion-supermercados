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

const $ = (id) => document.getElementById(id);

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
  $("alarmTitle").textContent = title || "Recordatorio de control semanal (Lunes)";
  $("alarmMessage").textContent = message || "Hay pendientes por reportar en las tiendas.";
  $("alarmBanner").classList.add("show");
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
  $("alarmBanner").classList.remove("show");
}

function switchPage(pageId) {
  document.querySelectorAll(".page").forEach((p) => p.classList.remove("active"));
  document.querySelectorAll(".nav-link").forEach((b) => b.classList.remove("active"));
  const target = $(`page-${pageId}`);
  const btn = document.querySelector(`.nav-link[data-page="${pageId}"]`);
  if (target) target.classList.add("active");
  if (btn) btn.classList.add("active");
  document.body.classList.remove("menu-open");

  if (pageId === "valijas" && typeof window.refreshValijasModule === "function") {
    window.refreshValijasModule();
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
    switchPage("registros");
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
    $("alarmBanner").classList.add("show");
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
      const { error: fnErr } = await sb.functions.invoke("manage-users", {
        body: { action: "toggle_active", target_user_id, active },
      });
      if (fnErr) return showToast("Error: " + fnErr.message);
      showToast(active ? "Usuario reactivado" : "Usuario bloqueado");
      loadUsers();
    });
  });
}

async function loadFuelLogs() {
  const tbody = $("fuelTable");
  if (!tbody) return;
  const { data } = await sb.from("fuel_reports").select("*").order("created_at", { ascending: false }).limit(50);
  state.fuelLogs = data || [];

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
          <td>${avail !== null ? `${formatNum(avail)} L` : "Sin reporte"}</td> <td>${pct !== null ? `${pct}%` : "—"}</td>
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
    .on("postgres_changes",
