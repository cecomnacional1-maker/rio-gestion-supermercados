:root {
  font-family: "Segoe UI", Arial, sans-serif;
  color: #203746;
  background: #f2f6f5;
  font-synthesis: none;
  text-rendering: optimizeLegibility;
  --ink: #203746;
  --muted: #788b95;
  --line: #e6eeec;
  --teal: #176b66;
  --deep: #103b46;
  --mint: #e9f4f1;
  --green: #39a978;
  --amber: #d49b31;
  --coral: #cf6355;
  --shadow: 0 12px 38px rgba(27, 57, 68, 0.07);
}
:root[data-role="cecom"] {
  --teal: #356da8;
  --deep: #24496f;
  --mint: #eaf2fa;
}
:root[data-role="coordinator"] {
  --teal: #2f8052;
  --deep: #1e5938;
  --mint: #eaf5ed;
}
:root[data-role="supervisor"] {
  --teal: #2f8052;
  --deep: #1e5938;
  --mint: #eaf5ed;
}
:root[data-role="operator"] {
  --teal: #a66914;
  --deep: #6d440c;
  --mint: #fff4df;
}
:root[data-theme="admin-violet"] {
  --teal: #7652a5;
  --deep: #4f3672;
  --mint: #f2ebfa;
}

* { box-sizing: border-box; }
body { margin: 0; min-width: 320px; background: #f2f6f5; }
button, input, select { font: inherit; }
button { cursor: pointer; }
.app-shell { min-height: 100vh; }
.topbar { height: 78px; display: flex; align-items: center; gap: 18px; padding: 0 34px; background: #fff; border-bottom: 1px solid var(--line); position: sticky; top: 0; z-index: 20; }
.icon-button { width: 38px; height: 38px; flex: 0 0 38px; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 4px; padding: 0; border: 1px solid transparent; border-radius: 10px; background: transparent; }
.icon-button:hover { border-color: #e4ece9; background: #f5f8f7; }
.icon-button span { display: block; width: 17px; height: 2px; border-radius: 2px; background: var(--teal); }
.brand { display: flex; align-items: center; gap: 11px; text-decoration: none; color: var(--ink); }
.brand-mark { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; color: var(--teal); background: var(--mint); font: 800 17px "Segoe UI", Arial, sans-serif; }
.brand strong { display: block; font: 800 14px "Segoe UI", Arial, sans-serif; letter-spacing: -.3px; }
.brand strong b { color: var(--teal); }
.brand small, .user-chip small { display: block; margin-top: 3px; color: var(--muted); font-size: 9px; letter-spacing: .55px; }
.topbar-right { margin-left: auto; display: flex; align-items: center; gap: 24px; }
.demo-pill { display: inline-flex; align-items: center; gap: 7px; padding: 8px 11px; border-radius: 30px; background: #fff6e6; color: #966a1c; font-size: 9px; font-weight: 700; letter-spacing: .45px; }
.demo-pill i, .online-dot { width: 7px; height: 7px; border-radius: 50%; display: inline-block; background: #d7a13a; }
.user-chip { display: flex; align-items: center; gap: 9px; }
.user-chip strong { display: block; font-size: 11px; }
.user-chip small { font-size: 10px; letter-spacing: 0; }
.avatar { width: 34px; height: 34px; display: grid; place-items: center; border-radius: 50%; background: var(--mint); color: var(--teal); font-weight: 700; font-size: 12px; }
.workspace { display: flex; min-height: calc(100vh - 78px); }
.sidebar { width: 245px; flex: 0 0 245px; display: flex; flex-direction: column; padding: 25px 14px 15px; background: #fff; border-right: 1px solid var(--line); transition: margin-left .22s ease, transform .22s ease; }
.workspace.sidebar-collapsed .sidebar { margin-left: -245px; }
.sidebar-heading { padding: 0 12px 15px; color: #91a0a6; font-size: 9px; font-weight: 700; letter-spacing: 1px; }
.sidebar nav { display: grid; gap: 4px; }
.nav-link { position: relative; display: flex; align-items: center; width: 100%; gap: 11px; padding: 11px 12px; border: 0; border-radius: 9px; background: transparent; color: #586e79; text-align: left; font-size: 12px; }
.nav-link:hover { background: #f6f9f8; color: var(--teal); }
.nav-link.active { background: var(--mint); color: var(--teal); font-weight: 700; }
.nav-link.active::before { content: ""; position: absolute; left: 0; top: 8px; bottom: 8px; width: 3px; border-radius: 4px; background: var(--teal); }
.nav-icon { width: 17px; color: #6f858e; font-size: 14px; text-align: center; }
.nav-link.active .nav-icon { color: var(--teal); }
.nav-badge { margin-left: auto; padding: 3px 7px; border-radius: 8px; background: #fff3da; color: #a8761d; font-size: 9px; font-weight: 700; }
.sidebar-bottom { margin-top: auto; padding: 14px 10px 4px; border-top: 1px solid #edf1f0; color: #82939a; font-size: 10px; }
.sidebar-bottom .online-dot { width: 6px; height: 6px; margin-right: 6px; background: var(--green); }
.main-content { width: min(100%, 1500px); margin: 0 auto; padding: 25px 30px 20px; }
.demo-notice { display: flex; align-items: center; gap: 10px; margin-bottom: 22px; padding: 10px 14px; border: 1px solid #f1dfb8; border-radius: 9px; background: #fffaf0; color: #856321; font-size: 11px; }
.demo-notice strong { font-size: 11px; }
.demo-notice span { color: #947a4a; }
.page { display: none; animation: appear .18s ease-out; }
.page.active { display: block; }
@keyframes appear { from { opacity: .5; transform: translateY(3px); } to { opacity: 1; transform: translateY(0); } }
.page-heading { display: flex; justify-content: space-between; align-items: center; gap: 18px; margin-bottom: 19px; }
.eyebrow { margin: 0 0 5px; color: var(--teal); font-size: 9px; font-weight: 700; letter-spacing: 1px; }
h1, h2, p { margin-top: 0; }
h1 { margin-bottom: 5px; font: 800 24px "Segoe UI", Arial, sans-serif; letter-spacing: -.7px; }
.subtitle { margin: 0; color: var(--muted); font-size: 12px; }
h2 { margin: 0; font: 700 13px "Segoe UI", Arial, sans-serif; }
.panel-heading p { margin: 5px 0 0; color: var(--muted); font-size: 10px; }
.select-wrap select, .filter-strip select, .filter-strip input, .field-label input, .field-label select { min-width: 0; width: 100%; padding: 11px 12px; border: 1px solid #dfe8e6; border-radius: 8px; outline: 0; background: #fff; color: var(--ink); font-size: 11px; }
.select-wrap select:focus, .filter-strip select:focus, .filter-strip input:focus, .field-label input:focus { border-color: #69a79b; box-shadow: 0 0 0 3px rgba(23, 107, 102, .08); }
.compact-select { width: 156px; }
.filter-strip { display: grid; grid-template-columns: 1fr 1fr 1fr auto; align-items: end; gap: 12px; margin-bottom: 17px; padding: 14px; border: 1px solid #edf1f0; border-radius: 11px; background: #fff; }
.filter-strip label, .field-label { display: grid; gap: 6px; color: #82939a; font-size: 9px; font-weight: 700; letter-spacing: .55px; }
.button { display: inline-flex; justify-content: center; align-items: center; gap: 8px; min-height: 39px; padding: 0 16px; border: 0; border-radius: 8px; font-size: 11px; font-weight: 700; transition: transform .12s, box-shadow .12s; }
.button:hover { transform: translateY(-1px); }
.button-primary { background: linear-gradient(105deg, var(--deep), var(--teal)); color: #fff; box-shadow: 0 5px 12px rgba(16, 59, 70, .12); }
.button-soft { border: 1px solid #dce8e4; background: var(--mint); color: var(--teal); }
.full-width { width: 100%; }
.metric-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 13px; margin-bottom: 15px; }
#page-dashboard .metric-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.metric-card { min-width: 0; padding: 16px; border: 1px solid #e8efed; border-radius: 12px; background: #fff; }
.metric-top { display: flex; align-items: center; gap: 9px; min-height: 26px; }
.metric-icon { width: 27px; height: 27px; display: grid; place-items: center; border-radius: 8px; font-size: 14px; }
.mint { background: #e8f4f0; color: #16816f; }
.amber { background: #fff4df; color: #c68b1a; }
.blue { background: #eaf1fa; color: #5682b8; }
.coral { background: #fcece9; color: #c95d4d; }
.metric-label { color: #7d8f98; font-size: 9px; font-weight: 700; letter-spacing: .45px; }
.metric-value { display: block; margin-top: 11px; font: 800 24px "Segoe UI", Arial, sans-serif; letter-spacing: -.5px; }
.metric-card small { display: block; margin-top: 5px; color: var(--muted); font-size: 9px; }
.content-grid { display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(240px, .85fr); gap: 14px; margin-bottom: 15px; }
.panel { min-width: 0; padding: 17px; border: 1px solid #e8efed; border-radius: 12px; background: #fff; }
.panel-heading { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 17px; }
.text-button { padding: 4px 0; border: 0; background: transparent; color: var(--teal); font-size: 10px; font-weight: 700; white-space: nowrap; }
.chart-area { display: grid; grid-template-columns: 27px 1fr; gap: 7px; height: 172px; }
.chart-area .y-labels { display: flex; flex-direction: column; justify-content: space-between; padding: 5px 0 20px; color: #8999a0; font-size: 9px; text-align: right; }
.chart-wrap { min-width: 0; display: flex; flex-direction: column; }
.chart-wrap svg { width: 100%; height: 148px; overflow: visible; }
.x-labels { display: flex; justify-content: space-between; gap: 3px; color: #8999a0; font-size: 8px; }
.status-numbers { display: grid; gap: 12px; margin: 5px 0 13px; }
.status-numbers > div { display: flex; align-items: center; gap: 7px; color: #5f747d; font-size: 10px; }
.status-numbers strong { margin-left: auto; color: var(--ink); }
.status-dot, .legend i { width: 7px; height: 7px; display: inline-block; border-radius: 50%; }
.green { background: var(--green); }
.yellow { background: #e3aa3c; }
.region-list { display: grid; gap: 8px; margin: 14px 0; padding-top: 11px; border-top: 1px solid #edf1f0; }
.region-row { display: flex; align-items: center; gap: 7px; color: #667b84; font-size: 9px; }
.region-row strong { margin-left: auto; color: var(--ink); }
.region-row button { padding: 0; border: 0; background: transparent; color: var(--teal); font-size: 9px; font-weight: 600; }
.table-panel { padding-bottom: 10px; }
.table-scroll { width: 100%; overflow-x: auto; }
table { width: 100%; border-collapse: collapse; text-align: left; white-space: nowrap; }
th { padding: 9px 10px; border-radius: 5px; background: #f5f8f7; color: #819198; font-size: 8px; font-weight: 700; letter-spacing: .4px; }
td { padding: 9px 10px; border-bottom: 1px solid #edf1f0; color: #526974; font-size: 9px; }
tbody tr:last-child td { border-bottom: 0; }
td strong { color: var(--ink); font-weight: 700; }
.state { display: inline-flex; align-items: center; gap: 5px; color: #26865f; font-size: 8px; font-weight: 700; }
.state.partial { color: #a9771f; }
.state i { width: 6px; height: 6px; display: inline-block; border-radius: 50%; background: var(--green); }
.state.partial i { background: #e3aa3c; }
.footer-note { padding: 21px 0 6px; color: #8a9aa0; text-align: center; font-size: 9px; }
.afluencia-filters { grid-template-columns: 1fr 1fr 1.15fr 1.15fr auto; }
.group-tabs { display: flex; align-items: center; gap: 7px; margin-bottom: 15px; padding: 9px 12px; border-radius: 9px; background: #f5f8f7; color: #778995; font-size: 10px; }
.group-tabs > span { margin-right: 4px; }
.group-tab { min-width: 65px; padding: 7px 10px; border: 1px solid #e2eae8; border-radius: 7px; background: #fff; color: #596e78; font-size: 10px; }
.group-tab.selected { border-color: var(--teal); background: var(--teal); color: #fff; font-weight: 700; }
.group-tabs small { margin-left: auto; color: #8b9ba0; font-size: 8px; }
.four-metrics { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.highlight-card { border-color: #d8ece6; background: var(--mint); }
.highlight-card .metric-value { font-size: 18px; }
.recovery-card { border-color: #d8ece6; }
.recovery-card .metric-value { color: var(--teal); }
.afluencia-content { grid-template-columns: minmax(0, 1.5fr) minmax(280px, .9fr); }
.large-chart { height: 220px; }
.large-chart .chart-wrap svg { height: 192px; }
.legend { display: inline-flex; align-items: center; gap: 5px; color: #657b84; font-size: 9px; }
.legend i { background: var(--green); }
.store-table-panel .panel-heading { margin-bottom: 12px; }
.store-table-panel table { min-width: 310px; }
.fuel-layout { display: grid; grid-template-columns: minmax(350px, .9fr) minmax(400px, 1.1fr); gap: 15px; }
.schedule-layout { display: grid; grid-template-columns: minmax(290px, .75fr) minmax(0, 1.6fr); gap: 14px; align-items: start; }
.schedule-form-panel form { display: grid; gap: 12px; margin-top: 18px; }
.schedule-form-panel .field-label input, .schedule-form-panel .field-label select { min-height: 42px; font-size: 11px; }
.schedule-time-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; }
.schedule-metrics { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.schedule-metrics .metric-card:last-child { grid-column: span 1; }
.schedule-table { min-width: 900px; }
.schedule-list-heading { align-items: flex-start; }
.schedule-list-heading .button { flex: 0 0 auto; font-size: 9px; }
.schedule-goal-box { margin-top: 22px; padding-top: 16px; border-top: 1px solid #edf1f0; }
.schedule-goal-box .panel-heading { margin-bottom: 10px; }
.schedule-goal-box form { gap: 10px; margin-top: 0; }
.schedule-goal-box .field-label input { min-height: 38px; }
.attendance-select { min-width: 112px; padding: 7px 8px; border: 1px solid #dfe8e6; border-radius: 7px; background: #fff; color: var(--ink); font-size: 9px; }
.attendance-select.present { border-color: #c9e8d9; background: #edf8f1; color: #267750; }
.attendance-select.late, .attendance-select.permission { border-color: #f0dfb8; background: #fff8e9; color: #986d21; }
.attendance-select.absent { border-color: #f1d2cd; background: #fff1ef; color: #ad5146; }
.schedule-empty { padding: 24px 12px; color: var(--muted); text-align: center; font-size: 11px; }
.fuel-form-panel, .fuel-list-panel { padding: 20px; }
.configured-callout, .reminder-box { display: flex; align-items: center; gap: 11px; padding: 12px; border-radius: 9px; background: var(--mint); }
.check-mark { width: 23px; height: 23px; display: grid; place-items: center; flex: 0 0 auto; border-radius: 50%; background: var(--teal); color: #fff; font-size: 13px; }
.configured-callout strong, .reminder-box strong { display: block; color: var(--teal); font-size: 10px; }
.configured-callout small, .reminder-box small { display: block; margin-top: 4px; color: #7d8f98; font-size: 9px; line-height: 1.4; }
.fuel-form-panel form { display: grid; gap: 15px; margin-top: 18px; }
.field-label input { min-height: 43px; font-size: 12px; }
.capacity-box { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; padding: 13px 10px; border: 1px solid #edf1f0; border-radius: 9px; background: #fafcfb; }
.capacity-box > div { display: grid; gap: 6px; }
.capacity-box span { color: #8999a0; font-size: 8px; font-weight: 700; }
.capacity-box strong { font-size: 11px; }
.field-hint, .prototype-note { margin: -9px 0 0; color: #84949b; font-size: 9px; line-height: 1.5; }
.fuel-level { padding: 12px 13px; border-radius: 9px; background: #f6f9f8; }
.level-heading { display: flex; justify-content: space-between; color: #809199; font-size: 9px; font-weight: 700; }
.level-heading strong { color: var(--teal); }
.progress-track { height: 9px; margin-top: 9px; overflow: hidden; border-radius: 99px; background: #e3ece9; }
.progress-fill { width: 0; height: 100%; border-radius: inherit; background: var(--green); transition: width .2s; }
.progress-fill.low { background: var(--coral); }
.fuel-level p { margin: 7px 0 0; color: #819199; font-size: 9px; }
.prototype-note { margin: -9px 0 0; text-align: center; }
.status-tag { display: inline-flex; align-items: center; padding: 7px 10px; border-radius: 30px; background: #f1f3f4; color: #73848c; font-size: 9px; font-weight: 700; white-space: nowrap; }
.status-tag.success { background: #e8f4ef; color: #29805d; }
.fuel-summary { display: grid; grid-template-columns: 1fr auto; gap: 3px; margin-bottom: 15px; padding: 12px; border-radius: 9px; background: #f5f8f7; }
.fuel-summary span { color: #758992; font-size: 10px; }
.fuel-summary strong { grid-column: 2; grid-row: 1 / span 2; align-self: center; font: 800 20px "Segoe UI", Arial, sans-serif; }
.fuel-summary small { color: #8a999e; font-size: 8px; }
.reminder-box { margin-top: 17px; background: #fff6e6; }
.reminder-icon { color: #b58124; font-size: 19px; }
.reminder-box strong { color: #986d21; }
.placeholder-page { max-width: 640px; margin: 80px auto; padding: 35px; border: 1px solid var(--line); border-radius: 14px; background: #fff; text-align: center; box-shadow: var(--shadow); }
.placeholder-page h1 { margin: 9px 0; }
.placeholder-page > p:not(.eyebrow) { margin: 0 auto 17px; color: var(--muted); font-size: 12px; line-height: 1.7; }
.placeholder-icon { width: 50px; height: 50px; display: grid; place-items: center; margin: 0 auto 15px; border-radius: 15px; background: var(--mint); color: var(--teal); font-size: 22px; }
.toast { position: fixed; right: 24px; bottom: 24px; z-index: 50; max-width: min(400px, calc(100vw - 32px)); padding: 12px 16px; transform: translateY(12px); border-radius: 9px; background: #153f48; color: white; box-shadow: var(--shadow); opacity: 0; pointer-events: none; font-size: 11px; transition: .2s; }
.toast.show { transform: translateY(0); opacity: 1; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
.scrim { display: none; }

@media (max-width: 1050px) {
  .sidebar { width: 210px; flex-basis: 210px; }
  .workspace.sidebar-collapsed .sidebar { margin-left: -210px; }
  .main-content { padding-inline: 20px; }
  .metric-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .schedule-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .afluencia-filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .afluencia-filters .button { grid-column: 2; }
}
@media (max-width: 760px) {
  .topbar { height: 65px; gap: 12px; padding: 0 15px; }
  .workspace.sidebar-collapsed .sidebar { margin-left: 0; }
  .menu-toggle { display: flex !important; }
  .topbar-right { gap: 8px; }
  .demo-pill { padding: 7px; font-size: 0; }
  .demo-pill i { margin: 0; }
  .user-chip > span:last-child { display: none; }
  .workspace { min-height: calc(100vh - 65px); }
  .sidebar { position: fixed; z-index: 31; top: 65px; bottom: 0; left: 0; width: 270px; transform: translateX(-105%); transition: transform .2s ease; box-shadow: var(--shadow); }
  .sidebar.open { transform: translateX(0); }
  .scrim.visible { position: fixed; z-index: 30; inset: 65px 0 0; display: block; background: rgba(15, 35, 40, .28); }
  .main-content { padding: 16px 13px 18px; }
  .demo-notice { align-items: flex-start; flex-direction: column; gap: 3px; margin-bottom: 17px; font-size: 10px; }
  .page-heading { align-items: flex-start; }
  h1 { font-size: 21px; }
  .subtitle { line-height: 1.5; }
  .filter-strip, .afluencia-filters { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; padding: 11px; }
  .filter-strip > .button { grid-column: 1 / -1; }
  .afluencia-filters .button { grid-column: 1 / -1; }
  .filter-strip label span { font-size: 8px; }
  .content-grid, .afluencia-content, .fuel-layout, .schedule-layout { grid-template-columns: minmax(0, 1fr); }
  .metric-grid { gap: 8px; }
  .metric-card { padding: 12px; }
  .metric-value { font-size: 20px; }
  .metric-label { font-size: 8px; }
  .panel { padding: 13px; }
  .group-tabs { flex-wrap: wrap; }
  .group-tabs small { width: 100%; margin: 2px 0 0; }
  .compact-select { width: 132px; }
  .compact-select select { padding: 9px 7px; font-size: 9px; }
  .fuel-layout { gap: 11px; }
  .fuel-form-panel, .fuel-list-panel { padding: 14px; }
}
@media (max-width: 400px) {
  .brand strong { font-size: 12px; }
  .brand small { font-size: 8px; }
  .metric-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .metric-value { font-size: 18px; }
  .page-heading { gap: 8px; }
  .compact-select { width: 115px; }
}
.formats-grid .panel { min-width: 0; }
.formats-grid .table-scroll table { width: 100%; table-layout: auto; }
#dynamicFormFields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 14px; }
#dynamicFormFields .field-label { display: flex; flex-direction: column; gap: 6px; min-width: 0; margin-bottom: 10px; }
#dynamicFormFields .dynamic-field-wide { grid-column: 1 / -1; }
@media (max-width: 760px) {
  #dynamicFormFields { grid-template-columns: minmax(0, 1fr); }
}
.admin-management-form { display: grid; gap: 11px; margin-top: 16px; }
.admin-management-form .field-label { min-width: 0; }
