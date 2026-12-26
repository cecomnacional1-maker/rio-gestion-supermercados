const regions = {
  Capital: [
    "El Marqués", "Paraíso", "Recreo", "La Candelaria", "Guarenas", "Guatire",
    "Los Campitos", "Los Palos Grandes", "Lomas del Sol", "Cigarral", "Charallave",
  ],
  Oriental: ["Plaza Mayor (Lechería)", "Puente Real", "Valle de la Pascua", "Puerto Ordaz", "Maturín Juanico", "Maturín Tipuro"],
  Insular: ["Juan Bautista", "Playa El Ángel", "Terranova", "Juan Griego", "Sambil Margarita", "31 de Julio"],
  Occidental: ["Barquisimeto"],
};

const stores = Object.entries(regions).flatMap(([region, names]) => names.map((name) => ({ name, region })));
const fuelStores = stores.filter(({ name }) => name !== "El Marqués");
const counts = new Map();
const localFuelKey = "rio-prototype-fuel-reports";
const localScheduleKey = "rio-prototype-schedules";
const localInspectorGoalsKey = "rio-prototype-inspector-goals";
const attendanceStatuses = ["Pendiente", "Presente", "Tarde", "Ausente", "Permiso"];
const demoPersonnel = {
  inspector: ["Inspector de prueba 01", "Inspector de prueba 02", "Inspector de prueba 03", "Inspector de prueba 04"],
  operator: ["Operador de prueba 01", "Operador de prueba 02", "Operador de prueba 03"],
  supervisor: ["Supervisor de prueba 01"],
};
const positionLabels = { inspector: "Inspector", operator: "Operador", supervisor: "Supervisor" };
let selectedGroup = "day";
let toastTimer;

const fmt = new Intl.NumberFormat("es-VE");
const usd = new Intl.NumberFormat("es-VE", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const byName = (name) => stores.find((store) => store.name === name);
const fuelCapacity = (name) => name === "Barquisimeto" ? { internal: 700, external: 3000 } : { internal: 600, external: 2400 };
const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const parseDate = (value) => {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
};
const dayKey = (date) => typeof date === "string" ? date : iso(date);

const demoSecurityEvents = [];
stores.forEach((store, index) => {
  const theftCases = (index * 5 + 3) % 6;
  for (let caseIndex = 0; caseIndex < theftCases; caseIndex += 1) {
    const day = String(1 + ((index * 3 + caseIndex * 2) % 10)).padStart(2, "0");
    demoSecurityEvents.push({
      store: store.name,
      region: store.region,
      date: `2026-12-${day}`,
      type: "theft",
      recovered: Math.round((3.75 + ((index * 19 + caseIndex * 11) % 640) / 100) * 100) / 100,
    });
  }
  const otherRecoveries = 1 + ((index * 7 + 1) % 4);
  for (let recoveryIndex = 0; recoveryIndex < otherRecoveries; recoveryIndex += 1) {
    const day = String(1 + ((index * 5 + recoveryIndex * 3 + 1) % 10)).padStart(2, "0");
    demoSecurityEvents.push({
      store: store.name,
      region: store.region,
      date: `2026-12-${day}`,
      type: ["consumption", "final", "egress"][(index + recoveryIndex) % 3],
      recovered: Math.round((1.2 + ((index * 23 + recoveryIndex * 17) % 520) / 100) * 100) / 100,
    });
  }
});
const daysInclusive = (start, end) => {
  const dates = [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const finish = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  for (; cursor <= finish && dates.length < 400; cursor.setDate(cursor.getDate() + 1)) dates.push(new Date(cursor));
  return dates;
};

function stableCount(storeIndex, day) {
  const d = parseDate(day);
  const seed = (storeIndex * 173 + d.getDate() * 47 + (d.getMonth() + 1) * 31) % 997;
  const total = 950 + seed * 3 + storeIndex * 35;
  const ratios = [0.23, 0.22, 0.27, 0.28];
  return ratios.map((ratio, index) => Math.round(total * ratio + ((seed + index * 13) % 29) - 14));
}

for (const date of daysInclusive(new Date(2026, 11, 1), new Date(2026, 11, 31))) {
  stores.forEach((store, index) => {
    const shouldHaveReport = (index * 7 + date.getDate()) % 11 !== 0;
    if (shouldHaveReport) counts.set(`${store.name}|${dayKey(date)}`, stableCount(index, dayKey(date)));
  });
}

function getDailyCount(store, date) {
  return counts.get(`${store.name}|${dayKey(date)}`) || null;
}

function getScopedStores(region, storeName) {
  return stores.filter((store) => (!region || store.region === region) && (!storeName || store.name === storeName));
}

function buildRegionOptions(select, includeAll = true) {
  select.replaceChildren();
  if (includeAll) select.add(new Option("Todas las regiones", ""));
  Object.keys(regions).forEach((region) => select.add(new Option(`Región ${region}`, region)));
}

function fillStoreOptions(select, region = "", includeAll = true) {
  const current = select.value;
  select.replaceChildren();
  if (includeAll) select.add(new Option("Todas las tiendas", ""));
  stores.filter((store) => !region || store.region === region)
    .forEach((store) => select.add(new Option(store.name, store.name)));
  if ([...select.options].some((option) => option.value === current)) select.value = current;
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function renderTableRows(target, records) {
  target.innerHTML = records.map(({ store, count, breakdown }) => {
    const status = count === null ? `<span class="state partial"><i></i>Pendiente</span>` :
      (breakdown?.some((value) => value === null) ? `<span class="state partial"><i></i>Parcial</span>` : `<span class="state"><i></i>Completo</span>`);
    const cells = breakdown ? breakdown.map((value) => `<td>${value === null ? "—" : fmt.format(value)}</td>`).join("") : "";
    return `<tr><td><strong>${store.name}</strong></td><td>${store.region}</td>${cells}<td><strong>${count === null ? "—" : fmt.format(count)}</strong></td><td>${status}</td></tr>`;
  }).join("");
}

function filterDailyDashboard() {
  const region = document.querySelector("#dashboardRegion").value;
  const storeName = document.querySelector("#dashboardStore").value;
  const date = parseDate(document.querySelector("#dashboardDate").value);
  const periodDays = Number(document.querySelector("#dashboardPeriod").value);
  const scoped = getScopedStores(region, storeName);
  const records = scoped.map((store) => {
    const breakdown = getDailyCount(store, dayKey(date));
    const total = breakdown ? breakdown.reduce((sum, value) => sum + value, 0) : null;
    return { store, count: total, breakdown };
  });
  const complete = records.filter((row) => row.count !== null);
  const total = complete.reduce((sum, row) => sum + row.count, 0);
  document.querySelector("#dashTotal").textContent = fmt.format(total);
  document.querySelector("#dashCoverage").textContent = `${complete.length} / ${records.length}`;
  document.querySelector("#dashPending").textContent = `${records.length - complete.length} tiendas sin reporte completo`;
  document.querySelector("#dashScope").textContent = region ? `Región ${region} · ${date.toLocaleDateString("es-VE")}` : `En ${date.toLocaleDateString("es-VE")}`;
  document.querySelector("#statusDateCaption").textContent = `Conteos del ${date.toLocaleDateString("es-VE")}`;
  document.querySelector("#dailyTableCaption").textContent = `${date.toLocaleDateString("es-VE")} · datos demostrativos`;
  document.querySelector("#dashChartCaption").textContent = region ? `Totales diarios · Región ${region}` : "Total de clientes en todas las tiendas";
  const periodStart = new Date(date);
  periodStart.setDate(periodStart.getDate() - periodDays + 1);
  const startKey = dayKey(periodStart);
  const endKey = dayKey(date);
  const securityEvents = demoSecurityEvents.filter((item) =>
    (!region || item.region === region) &&
    (!storeName || item.store === storeName) &&
    item.date >= startKey && item.date <= endKey
  );
  const recoveredTotal = securityEvents.reduce((sum, item) => sum + item.recovered, 0);
  const theftCasesByStore = new Map();
  const recoveredByStore = new Map();
  securityEvents.forEach((item) => {
    recoveredByStore.set(item.store, (recoveredByStore.get(item.store) || 0) + item.recovered);
  });
  securityEvents.filter((item) => item.type === "theft").forEach((item) => {
    theftCasesByStore.set(item.store, (theftCasesByStore.get(item.store) || 0) + 1);
  });
  const topTheftStore = [...theftCasesByStore.entries()].sort((a, b) => b[1] - a[1])[0];
  const topRecoveryStore = [...recoveredByStore.entries()].sort((a, b) => b[1] - a[1])[0];
  const periodLabel = `Últimos ${periodDays} días`;
  document.querySelector("#dashRecovered").textContent = usd.format(recoveredTotal);
  document.querySelector("#dashRecoveryPeriod").textContent = periodLabel;
  document.querySelector("#dashTheftCases").textContent = fmt.format(securityEvents.filter((item) => item.type === "theft").length);
  document.querySelector("#dashTheftPeriod").textContent = periodLabel;
  document.querySelector("#dashTopTheftStore").textContent = topTheftStore?.[0] || "Sin casos";
  document.querySelector("#dashTopTheftCount").textContent = topTheftStore ? `${fmt.format(topTheftStore[1])} casos · ${periodLabel.toLowerCase()}` : "No se reportaron casos en el período";
  document.querySelector("#dashTopRecoveryStore").textContent = topRecoveryStore?.[0] || "Sin recuperaciones";
  document.querySelector("#dashTopRecoveryAmount").textContent = topRecoveryStore ? `${usd.format(topRecoveryStore[1])} · ${periodLabel.toLowerCase()}` : "No se reportaron recuperaciones en el período";
  document.querySelector("#dashboardTable").innerHTML = records.map(({ store, count, breakdown }) => {
    const status = count === null ? `<span class="state partial"><i></i>Pendiente</span>` :
      breakdown.some((value) => value === null) ? `<span class="state partial"><i></i>Parcial</span>` : `<span class="state"><i></i>Completo</span>`;
    const parts = breakdown ? breakdown.map((value) => `<td>${value === null ? "—" : fmt.format(value)}</td>`).join("") : "<td>—</td>".repeat(4);
    return `<tr><td><strong>${store.name}</strong></td><td>${store.region}</td>${parts}<td><strong>${count === null ? "—" : fmt.format(count)}</strong></td><td>${status}</td></tr>`;
  }).join("");
  document.querySelector("#statusComplete").textContent = complete.length;
  document.querySelector("#statusPending").textContent = records.length - complete.length;
  document.querySelector("#statusRegionList").innerHTML = Object.entries(regions).map(([name]) => {
    const regionRecords = records.filter((row) => row.store.region === name);
    const submitted = regionRecords.filter((row) => row.count !== null).length;
    return `<div class="region-row"><button type="button" data-region="${name}">Región ${name}</button><span>${submitted}/${regionRecords.length}</span><strong>${regionRecords.length ? Math.round(submitted / regionRecords.length * 100) : 0}%</strong></div>`;
  }).join("");
  document.querySelectorAll("#statusRegionList [data-region]").forEach((button) => button.addEventListener("click", () => {
    document.querySelector("#dashboardRegion").value = button.dataset.region;
    fillStoreOptions(document.querySelector("#dashboardStore"), button.dataset.region);
    filterDailyDashboard();
  }));
  drawChart(document.querySelector("#dashboardChart"), document.querySelector("#dashboardChartLabels"), lastSevenDays(date).map((d) => ({
    label: d.toLocaleDateString("es-VE", { day: "2-digit", month: "short" }),
    value: getScopedStores(region, storeName).reduce((sum, item) => {
      const daily = getDailyCount(item, dayKey(d));
      return sum + (daily ? daily.reduce((a, b) => a + b, 0) : 0);
    }, 0),
  })), 148, 6);
}

function lastSevenDays(end) {
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(end);
    date.setDate(date.getDate() - 6 + index);
    return date;
  });
}

function collectAfluencia() {
  const start = parseDate(document.querySelector("#dateFrom").value);
  const end = parseDate(document.querySelector("#dateTo").value);
  const region = document.querySelector("#regionFilter").value;
  const storeName = document.querySelector("#storeFilter").value;
  if (start > end) {
    showToast("La fecha Desde debe ser anterior a la fecha Hasta.");
    return null;
  }
  const dates = daysInclusive(start, end);
  const scoped = getScopedStores(region, storeName);
  const daily = dates.map((date) => {
    const values = scoped.map((store) => {
      const breakdown = getDailyCount(store, dayKey(date));
      return breakdown ? breakdown.reduce((sum, value) => sum + value, 0) : null;
    });
    const completeValues = values.filter((value) => value !== null);
    return { date, label: date.toLocaleDateString("es-VE", { day: "2-digit", month: "short" }), total: completeValues.reduce((sum, value) => sum + value, 0), reported: completeValues.length, target: scoped.length, partial: completeValues.length !== scoped.length };
  });
  const storeTotals = scoped.map((store) => {
    const values = dates.map((date) => getDailyCount(store, dayKey(date))).filter(Boolean);
    return { store, count: values.reduce((sum, row) => sum + row.reduce((a, b) => a + b, 0), 0), reports: values.length };
  }).sort((a, b) => b.count - a.count);
  return { dates, scoped, daily, storeTotals };
}

function groupData(data, group) {
  if (group === "day") return data;
  const groups = new Map();
  data.forEach((item) => {
    const d = item.date;
    let key;
    let label;
    if (group === "month") {
      key = `${d.getFullYear()}-${d.getMonth()}`;
      label = d.toLocaleDateString("es-VE", { month: "short", year: "2-digit" });
    } else {
      const monday = new Date(d);
      monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      key = dayKey(monday);
      label = `Sem. ${monday.toLocaleDateString("es-VE", { day: "2-digit", month: "short" })}`;
    }
    if (!groups.has(key)) groups.set(key, { date: d, label, total: 0, reported: 0, target: 0, partial: false });
    const current = groups.get(key);
    current.total += item.total;
    current.reported += item.reported;
    current.target += item.target;
    current.partial ||= item.partial;
  });
  return [...groups.values()];
}

function filterAfluencia() {
  const result = collectAfluencia();
  if (!result) return;
  const total = result.daily.reduce((sum, item) => sum + item.total, 0);
  const daysReported = result.daily.filter((item) => item.reported > 0).length;
  const totalReports = result.daily.reduce((sum, item) => sum + item.reported, 0);
  const expectedReports = result.daily.reduce((sum, item) => sum + item.target, 0);
  const busiest = result.storeTotals[0];
  document.querySelector("#periodTotal").textContent = fmt.format(total);
  document.querySelector("#periodAverage").textContent = fmt.format(Math.round(total / Math.max(daysReported, 1)));
  document.querySelector("#periodCoverage").textContent = `${totalReports} / ${expectedReports}`;
  document.querySelector("#periodCoverageHint").textContent = `${Math.round(totalReports / Math.max(expectedReports, 1) * 100)}% de reportes diarios recibidos`;
  document.querySelector("#busiestStore").textContent = busiest?.store.name || "—";
  document.querySelector("#busiestCount").textContent = busiest ? `${fmt.format(busiest.count)} clientes · ${busiest.store.region}` : "Sin datos en el período";
  const grouped = groupData(result.daily, selectedGroup);
  const groupLabels = { day: "día", week: "semana", month: "mes" };
  document.querySelector("#afluenciaChartTitle").textContent = `Total de clientes por ${groupLabels[selectedGroup]}`;
  document.querySelector("#storeTableTitle").textContent = result.storeTotals.length === 1 ? result.storeTotals[0].store.name : "Por tienda · período";
  document.querySelector("#storeTableSubtitle").textContent = `${result.scoped.length} tiendas filtradas · estado de reporte`;
  document.querySelector("#afluenciaTable").innerHTML = result.storeTotals.slice(0, 12).map(({ store, count, reports }) => {
    const complete = reports === result.dates.length;
    const state = complete ? `<span class="state"><i></i>Completo</span>` : `<span class="state partial"><i></i>${reports ? "Parcial" : "Pendiente"}</span>`;
    return `<tr data-store-row="${store.name}"><td><strong>${store.name}</strong><br><span class="tiny muted">${store.region}</span></td><td><strong>${fmt.format(count)}</strong></td><td>${state}</td></tr>`;
  }).join("");
  document.querySelectorAll("#afluenciaTable [data-store-row]").forEach((row) => row.addEventListener("click", () => {
    document.querySelector("#storeFilter").value = row.dataset.storeRow;
    filterAfluencia();
  }));
  const yValues = document.querySelector("#afluenciaYAxis");
  const max = Math.max(...grouped.map((item) => item.total), 1);
  yValues.innerHTML = [max, max * .66, max * .33, 0].map((value) => `<span>${value ? fmt.format(Math.round(value / 100) * 100) : "0"}</span>`).join("");
  drawChart(document.querySelector("#afluenciaChart"), document.querySelector("#afluenciaChartLabels"), grouped.map((item) => ({ label: item.label, value: item.total })), 192, max, grouped.map((item) => item.partial));
}

function drawChart(svg, labelsElement, data, height, maxHint, partial = []) {
  if (!data.length) {
    svg.innerHTML = "";
    labelsElement.innerHTML = "";
    return;
  }
  const width = 640;
  const top = 7;
  const bottom = height - 12;
  const max = maxHint && maxHint > 20 ? maxHint * 1000 : Math.max(...data.map((item) => item.value), 1) * 1.12;
  const step = data.length > 1 ? width / (data.length - 1) : width / 2;
  const coords = data.map((item, index) => {
    const x = data.length > 1 ? 8 + (width - 16) * index / (data.length - 1) : width / 2;
    const y = bottom - (item.value / max) * (bottom - top);
    return [x, y];
  });
  const line = coords.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const area = `${line} L${coords.at(-1)[0].toFixed(1)} ${bottom} L${coords[0][0].toFixed(1)} ${bottom} Z`;
  const grid = [0, 1, 2, 3].map((index) => `<line x1="0" y1="${top + (bottom - top) * index / 3}" x2="${width}" y2="${top + (bottom - top) * index / 3}" stroke="#edf1f0" stroke-width="1"/>`).join("");
  const dots = coords.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="3" fill="${partial[i] ? "#d49b31" : "#16816f"}"><title>${data[i].label}: ${fmt.format(data[i].value)}${partial[i] ? " (con reportes pendientes)" : ""}</title></circle>`).join("");
  svg.innerHTML = `${grid}<path d="${area}" fill="#ddefe9" opacity=".8"/><path d="${line}" fill="none" stroke="#16816f" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>${dots}`;
  const maxLabels = 9;
  const indexes = new Set(Array.from({ length: Math.min(maxLabels, data.length) }, (_, i) => Math.round(i * (data.length - 1) / (Math.min(maxLabels, data.length) - 1 || 1))));
  labelsElement.innerHTML = data.map((item, index) => `<span class="${indexes.has(index) ? "" : "invisible-label"}">${item.label}</span>`).join("");
}

function loadFuelReports() {
  try { return JSON.parse(localStorage.getItem(localFuelKey) || "{}"); }
  catch { return {}; }
}

function saveFuelReports(data) {
  localStorage.setItem(localFuelKey, JSON.stringify(data));
}

function defaultFuelReport(store, index) {
  const capacity = fuelCapacity(store.name);
  const total = capacity.internal + capacity.external;
  const available = Math.round(total * (0.42 + (index * 13 % 47) / 100));
  return { available, percent: Math.round(available / total * 100), reported: false };
}

function renderFuel() {
  const select = document.querySelector("#fuelStore");
  const current = select.value || "Barquisimeto";
  select.replaceChildren(...fuelStores.map(({ name }) => new Option(name, name)));
  select.value = fuelStores.some(({ name }) => name === current) ? current : "Barquisimeto";
  updateFuelCapacity();
  const localReports = loadFuelReports();
  document.querySelector("#fuelReportedCount").textContent = `${Object.keys(localReports).length} reportes locales de prueba · no visibles en otros equipos`;
  document.querySelector("#fuelTable").innerHTML = fuelStores.map((store, index) => {
    const capacity = fuelCapacity(store.name);
    const total = capacity.internal + capacity.external;
    const report = localReports[store.name] || defaultFuelReport(store, index);
    const status = report.reported ? `<span class="state"><i></i>Local</span>` : report.percent < 30 ? `<span class="state partial"><i></i>Alerta</span>` : `<span class="state"><i></i>Demo</span>`;
    return `<tr><td><strong>${store.name}</strong><br><span class="tiny muted">${store.region}</span></td><td>${fmt.format(report.available)} L</td><td>${Math.round(report.available / total * 100)}%</td><td>${status}</td></tr>`;
  }).join("");
}

function updateFuelCapacity() {
  const store = document.querySelector("#fuelStore").value || "Barquisimeto";
  const capacity = fuelCapacity(store);
  document.querySelector("#internalCapacity").textContent = `${fmt.format(capacity.internal)} L`;
  document.querySelector("#externalCapacity").textContent = `${fmt.format(capacity.external)} L`;
  document.querySelector("#totalCapacity").textContent = `${fmt.format(capacity.internal + capacity.external)} L`;
  const input = document.querySelector("#fuelAvailable");
  input.max = capacity.internal + capacity.external;
  updateFuelLevel();
}

function updateFuelLevel() {
  const input = document.querySelector("#fuelAvailable");
  const capacity = fuelCapacity(document.querySelector("#fuelStore").value || "Barquisimeto");
  const total = capacity.internal + capacity.external;
  const available = Number(input.value);
  const valid = input.value !== "" && Number.isFinite(available) && available >= 0 && available <= total;
  const percent = valid ? Math.round(available / total * 100) : null;
  document.querySelector("#fuelPercent").textContent = percent === null ? "—" : `${percent}%`;
  const progress = document.querySelector("#fuelProgress");
  progress.style.width = `${percent ?? 0}%`;
  progress.classList.toggle("low", percent !== null && percent < 30);
  document.querySelector("#fuelStatus").textContent = percent === null ? `Capacidad total: ${fmt.format(total)} L. Ingresa una lectura entre 0 y ${fmt.format(total)} litros.` : percent < 30 ? "Alerta: disponible bajo el umbral de 30%." : "Nivel sobre el umbral de alerta de 30%.";
  input.setCustomValidity(valid || input.value === "" ? "" : `El valor debe estar entre 0 y ${fmt.format(total)} litros.`);
}

function exportCsv() {
  const result = collectAfluencia();
  if (!result) return;
  const rows = [["Fecha", "Tienda", "Región", "Clientes", "Estado"]];
  result.dates.forEach((date) => result.scoped.forEach((store) => {
    const breakdown = getDailyCount(store, dayKey(date));
    const total = breakdown ? breakdown.reduce((sum, count) => sum + count, 0) : "";
    rows.push([dayKey(date), store.name, store.region, total, breakdown ? "Completo" : "Pendiente"]);
  }));
  const csv = "\uFEFF" + rows.map((row) => row.map((field) => `"${String(field).replaceAll('"', '""')}"`).join(";")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  link.download = "afluencia-demostrativa.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}

function showPage(name) {
  document.querySelectorAll(".page").forEach((page) => page.classList.toggle("active", page.id === `page-${name}`));
  document.querySelectorAll(".nav-link").forEach((link) => link.classList.toggle("active", link.dataset.page === name));
  document.querySelector("#sidebar").classList.remove("open");
  document.querySelector("#scrim").classList.remove("visible");
  document.querySelector("#menuToggle").setAttribute("aria-expanded", "false");
  if (name === "dashboard") filterDailyDashboard();
  if (name === "afluencia") filterAfluencia();
  if (name === "gasoil") renderFuel();
  if (name === "horarios") renderSchedules();
}

document.querySelectorAll(".nav-link").forEach((link) => link.addEventListener("click", () => showPage(link.dataset.page)));
document.querySelectorAll("[data-go]").forEach((link) => link.addEventListener("click", () => showPage(link.dataset.go)));
document.querySelector("#menuToggle").addEventListener("click", () => {
  const workspace = document.querySelector(".workspace");
  if (window.matchMedia("(max-width: 760px)").matches) {
    const open = document.querySelector("#sidebar").classList.toggle("open");
    document.querySelector("#scrim").classList.toggle("visible", open);
    document.querySelector("#menuToggle").setAttribute("aria-expanded", String(open));
    return;
  }
  const collapsed = workspace.classList.toggle("sidebar-collapsed");
  document.querySelector("#menuToggle").setAttribute("aria-expanded", String(!collapsed));
});
document.querySelector("#scrim").addEventListener("click", () => showPage(document.querySelector(".nav-link.active")?.dataset.page || "dashboard"));
document.querySelector("#dashboardRegion").addEventListener("change", (event) => fillStoreOptions(document.querySelector("#dashboardStore"), event.target.value));
document.querySelector("#dashboardApply").addEventListener("click", filterDailyDashboard);
document.querySelector("#dashboardDate").addEventListener("change", filterDailyDashboard);
document.querySelector("#dashboardPeriod").addEventListener("change", filterDailyDashboard);
document.querySelector("#regionFilter").addEventListener("change", (event) => {
  fillStoreOptions(document.querySelector("#storeFilter"), event.target.value);
});
document.querySelector("#applyFilters").addEventListener("click", filterAfluencia);
document.querySelectorAll(".group-tab").forEach((button) => button.addEventListener("click", () => {
  selectedGroup = button.dataset.group;
  document.querySelectorAll(".group-tab").forEach((tab) => tab.classList.toggle("selected", tab === button));
  filterAfluencia();
}));
document.querySelector("#exportCsv").addEventListener("click", exportCsv);
document.querySelector("#fuelStore").addEventListener("change", updateFuelCapacity);
document.querySelector("#fuelAvailable").addEventListener("input", updateFuelLevel);
document.querySelector("#fuelForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = document.querySelector("#fuelAvailable");
  const storeName = document.querySelector("#fuelStore").value;
  const capacity = fuelCapacity(storeName);
  const total = capacity.internal + capacity.external;
  const available = Number(input.value);
  if (!input.reportValidity() || !Number.isFinite(available) || available < 0 || available > total) return;
  const report = { available, percent: Math.round(available / total * 100), reported: true, savedAt: new Date().toISOString() };
  const reports = loadFuelReports();
  reports[storeName] = report;
  saveFuelReports(reports);
  renderFuel();
  document.querySelector("#fuelStore").value = storeName;
  input.value = "";
  updateFuelCapacity();
  showToast(`Reporte de demostración guardado para ${storeName}. Solo está en este navegador.`);
});

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function loadSchedules() {
  try {
    const records = JSON.parse(localStorage.getItem(localScheduleKey) || "[]");
    return Array.isArray(records) ? records : [];
  } catch {
    return [];
  }
}

function saveSchedules(records) {
  localStorage.setItem(localScheduleKey, JSON.stringify(records));
}

function loadInspectorGoals() {
  try {
    const goals = JSON.parse(localStorage.getItem(localInspectorGoalsKey) || "{}");
    return goals && typeof goals === "object" && !Array.isArray(goals) ? goals : {};
  } catch {
    return {};
  }
}

function inspectorGoalKey(store, start, end) {
  return `${store}|${start}|${end}`;
}

function timeAsMinutes(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function shiftsOverlap(firstStart, firstEnd, secondStart, secondEnd) {
  const firstFrom = timeAsMinutes(firstStart);
  const firstTo = timeAsMinutes(firstEnd) <= firstFrom ? timeAsMinutes(firstEnd) + 1440 : timeAsMinutes(firstEnd);
  const secondFrom = timeAsMinutes(secondStart);
  const secondTo = timeAsMinutes(secondEnd) <= secondFrom ? timeAsMinutes(secondEnd) + 1440 : timeAsMinutes(secondEnd);
  return [-1440, 0, 1440].some((offset) => firstFrom < secondTo + offset && firstTo > secondFrom + offset);
}

function renderSchedules() {
  const date = document.querySelector("#scheduleViewDate").value;
  const region = document.querySelector("#scheduleRegionFilter").value;
  const storeName = document.querySelector("#scheduleStoreFilter").value;
  const goals = loadInspectorGoals();
  const records = loadSchedules().filter((shift) =>
    shift.date === date &&
    (!region || shift.region === region) &&
    (!storeName || shift.store === storeName)
  ).sort((a, b) => a.start.localeCompare(b.start));
  const present = records.filter((shift) => shift.attendance === "Presente").length;
  const absent = records.filter((shift) => shift.attendance === "Ausente").length;
  const shiftGroups = new Map();
  records.forEach((shift) => {
    const key = inspectorGoalKey(shift.store, shift.start, shift.end);
    const group = shiftGroups.get(key) || { store: shift.store, start: shift.start, end: shift.end, inspectors: 0 };
    if (shift.position === "inspector") group.inspectors += 1;
    shiftGroups.set(key, group);
  });
  const groupsWithGoals = [...shiftGroups.values()].filter((group) =>
    Object.hasOwn(goals, inspectorGoalKey(group.store, group.start, group.end))
  );
  const assignedInspectors = groupsWithGoals.reduce((sum, group) => sum + group.inspectors, 0);
  const targetInspectors = groupsWithGoals.reduce((sum, group) =>
    sum + Number(goals[inspectorGoalKey(group.store, group.start, group.end)]), 0);
  document.querySelector("#schedulePlanned").textContent = fmt.format(records.length);
  document.querySelector("#schedulePresent").textContent = fmt.format(present);
  document.querySelector("#scheduleAbsent").textContent = fmt.format(absent);
  document.querySelector("#scheduleInspectorCoverage").textContent = `${fmt.format(assignedInspectors)} / ${fmt.format(targetInspectors)}`;
  document.querySelector("#scheduleInspectorHint").textContent = groupsWithGoals.length
    ? `${groupsWithGoals.length} turnos con meta configurada`
    : "Configura metas por tienda y horario";
  document.querySelector("#scheduleListCaption").textContent = `${parseDate(date).toLocaleDateString("es-VE")} · ${records.length} turnos · asistencia registrada por supervisión`;
  document.querySelector("#scheduleTable").innerHTML = records.length ? records.map((shift) => {
    const selectedStore = byName(shift.store);
    const attendance = attendanceStatuses.includes(shift.attendance) ? shift.attendance : "Pendiente";
    const groupKey = inspectorGoalKey(shift.store, shift.start, shift.end);
    const goal = Object.hasOwn(goals, groupKey) ? Number(goals[groupKey]) : null;
    const group = shiftGroups.get(groupKey);
    const options = attendanceStatuses.map((status) =>
      `<option value="${status}" ${attendance === status ? "selected" : ""}>${status}</option>`
    ).join("");
    const updated = shift.attendanceUpdatedAt
      ? `${shift.attendanceUpdatedBy || "Supervisor de prueba"} · ${new Date(shift.attendanceUpdatedAt).toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })}`
      : "Pendiente";
    return `<tr><td><strong>${escapeHtml(shift.store)}</strong><br><span class="tiny muted">${escapeHtml(selectedStore?.region || shift.region)}</span></td><td>${escapeHtml(positionLabels[shift.position] || "Personal")}</td><td>${escapeHtml(shift.operator)}</td><td>${escapeHtml(shift.start)}–${escapeHtml(shift.end)}</td><td>${group.inspectors} / ${goal === null ? "Sin meta" : fmt.format(goal)}</td><td><select class="attendance-select ${attendance.toLowerCase()}" data-attendance-id="${escapeHtml(shift.id)}" aria-label="Asistencia de ${escapeHtml(shift.operator)}">${options}</select></td><td>${escapeHtml(updated)}</td></tr>`;
  }).join("") : `<tr><td class="schedule-empty" colspan="7">No hay turnos registrados para esta fecha y selección.</td></tr>`;
}

function updatePersonnelOptions() {
  const position = document.querySelector("#shiftPosition").value;
  const select = document.querySelector("#shiftOperator");
  select.replaceChildren(new Option("Selecciona una persona", ""));
  demoPersonnel[position].forEach((name) => select.add(new Option(name, name)));
}

document.querySelector("#shiftPosition").addEventListener("change", updatePersonnelOptions);
document.querySelector("#scheduleRegionFilter").addEventListener("change", (event) => {
  fillStoreOptions(document.querySelector("#scheduleStoreFilter"), event.target.value);
  renderSchedules();
});
document.querySelector("#scheduleStoreFilter").addEventListener("change", renderSchedules);
document.querySelector("#scheduleViewDate").addEventListener("change", renderSchedules);
document.querySelector("#scheduleForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const date = document.querySelector("#shiftDate").value;
  const store = document.querySelector("#shiftStore").value;
  const operator = document.querySelector("#shiftOperator").value;
  const position = document.querySelector("#shiftPosition").value;
  const start = document.querySelector("#shiftStart").value;
  const end = document.querySelector("#shiftEnd").value;
  if (!event.currentTarget.reportValidity()) return;
  if (start === end) {
    showToast("La hora de inicio y fin no pueden ser iguales.");
    return;
  }
  const records = loadSchedules();
  const hasConflict = records.some((shift) =>
    shift.date === date && shift.operator === operator &&
    shiftsOverlap(shift.start, shift.end, start, end)
  );
  if (hasConflict) {
    showToast("Esta persona ya tiene un turno que se cruza con ese horario.");
    return;
  }
  const assignedStore = byName(store);
  records.push({
    id: crypto.randomUUID(),
    date,
    store,
    region: assignedStore.region,
    position,
    operator,
    start,
    end,
    attendance: "Pendiente",
    createdAt: new Date().toISOString(),
    attendanceUpdatedAt: null,
  });
  saveSchedules(records);
  document.querySelector("#scheduleViewDate").value = date;
  document.querySelector("#scheduleRegionFilter").value = "";
  fillStoreOptions(document.querySelector("#scheduleStoreFilter"), "");
  document.querySelector("#scheduleStoreFilter").value = "";
  document.querySelector("#shiftDate").value = date;
  document.querySelector("#shiftStart").value = "";
  document.querySelector("#shiftEnd").value = "";
  renderSchedules();
  showToast(`Turno de demostración guardado para ${operator}. Solo está en este navegador.`);
});
document.querySelector("#inspectorGoalForm").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!event.currentTarget.reportValidity()) return;
  const store = document.querySelector("#goalStore").value;
  const start = document.querySelector("#goalStart").value;
  const end = document.querySelector("#goalEnd").value;
  const count = Number(document.querySelector("#goalCount").value);
  if (start === end) {
    showToast("La hora de inicio y fin de la meta no pueden ser iguales.");
    return;
  }
  if (!Number.isInteger(count) || count < 0 || count > 99) {
    showToast("La meta debe ser un número entero entre 0 y 99.");
    return;
  }
  const goals = loadInspectorGoals();
  goals[inspectorGoalKey(store, start, end)] = count;
  localStorage.setItem(localInspectorGoalsKey, JSON.stringify(goals));
  renderSchedules();
  showToast(`Meta de ${count} inspectores guardada para ${store}, ${start}–${end}.`);
});
document.querySelector("#scheduleReset").addEventListener("click", () => {
  const confirmed = window.confirm("¿Reiniciar la demostración? Se borrarán solo los turnos, asistencias y metas locales de este navegador. Las tiendas, regiones y Supabase no se modificarán.");
  if (!confirmed) return;
  localStorage.removeItem(localScheduleKey);
  localStorage.removeItem(localInspectorGoalsKey);
  renderSchedules();
  showToast("Demostración reiniciada a cero en este navegador.");
});
document.querySelector("#scheduleTable").addEventListener("change", (event) => {
  const shiftId = event.target.dataset.attendanceId;
  if (!shiftId) return;
  const records = loadSchedules();
  const shift = records.find((item) => item.id === shiftId);
  if (!shift || !attendanceStatuses.includes(event.target.value)) return;
  shift.attendance = event.target.value;
  shift.attendanceUpdatedAt = new Date().toISOString();
  shift.attendanceUpdatedBy = "Supervisor de prueba";
  saveSchedules(records);
  renderSchedules();
  showToast("Asistencia de demostración actualizada en este navegador.");
});

buildRegionOptions(document.querySelector("#dashboardRegion"));
fillStoreOptions(document.querySelector("#dashboardStore"));
buildRegionOptions(document.querySelector("#regionFilter"));
fillStoreOptions(document.querySelector("#storeFilter"));
document.querySelector("#scheduleViewDate").value = iso(new Date());
document.querySelector("#shiftDate").value = iso(new Date());
buildRegionOptions(document.querySelector("#scheduleRegionFilter"));
fillStoreOptions(document.querySelector("#scheduleStoreFilter"), "");
fillStoreOptions(document.querySelector("#shiftStore"), "", false);
fillStoreOptions(document.querySelector("#goalStore"), "", false);
updatePersonnelOptions();
if (window.matchMedia("(max-width: 760px)").matches) {
  document.querySelector("#menuToggle").setAttribute("aria-expanded", "false");
}
renderFuel();
filterDailyDashboard();
filterAfluencia();
renderSchedules();
