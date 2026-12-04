/**
 * ALMACÉN MARCRES — TODO EL SERVIDOR EN UN SOLO ARCHIVO.
 * En Apps Script debe haber SOLO este archivo (llámalo Código.gs). Si hay otros (api.gs, reinicio…), elimínalos.
 * Después de pegarlo: Implementar → Gestionar implementaciones → ✏️ → Versión: «Nueva versión» → Implementar.
 * Se genera con server/unir.py a partir de Code.gs y api.gs; no lo edites a mano.
 */

/**
 * Almacén Marcres — servidor (Google Apps Script).
 * Los datos viven en la hoja «Almacén Marcres - Datos» de la carpeta «Almacén Marcres».
 * La página de la app son los archivos app_parte_1.html … app_parte_5.html de esa misma carpeta.
 *
 * Instalación (una sola vez): ejecutar instalar(), luego Implementar > Nueva implementación >
 * Aplicación web, «Ejecutar como: yo», «Quién tiene acceso: cualquier usuario».
 */

var CARPETA_ID = '19gQiUbNmW33pNP2MildmnEKMecKA0fRw';   // carpeta «Almacén Marcres» en Drive
// Huella de cada parte de la página, para avisar si alguna se subió mal.
var PARTES_MD5 = ['137f3a2d3ef8a56ce63670756a176d57', '25f9264c0c902507cfd2d21dd7081437', 'ca6dcf704ab6890681ec4984244eb066', '8568d491323870afdccc86e1fb650211', '3cd0c3a43401e705061ad23ae95481dd'];

var SHELVES = ['celeste', 'verde', 'gris', 'rojo', 'azul', 'marron', 'negro', 'verdeclaro'];
var COLS = {
  Productos:   ['codigo', 'nombre', 'descripcion', 'ubicacion', 'cantidad', 'minimo', 'prestamo', 'proveedor', 'foto', 'actualizado', 'actualizadoPor', 'creado', 'creadoPor'],
  Movimientos: ['fecha', 'tipo', 'codigo', 'producto', 'delta', 'antes', 'despues', 'tecnico', 'tecnicoId', 'destino', 'empresa', 'comunidad', 'detalle'],
  Tecnicos:    ['id', 'nombre', 'activo', 'restringido', 'alta'],
  Prestamos:   ['id', 'codigo', 'producto', 'tecnico', 'tecnicoId', 'destino', 'empresa', 'comunidad', 'salida', 'abierto', 'devuelto', 'devueltoPor'],
  Clientes:    ['nombre', 'empresa', 'origen', 'alta', 'altaPor'],
  Proveedores: ['nombre', 'empresas'],
};
var HEADERS = {
  Productos:   ['Código', 'Nombre', 'Descripción', 'Estante', 'Cantidad', 'Stock mínimo', 'Préstamo', 'Proveedor', 'Foto (Drive)', 'Actualizado', 'Actualizado por', 'Creado', 'Creado por'],
  Movimientos: ['Fecha', 'Tipo', 'Código', 'Producto', 'Cantidad', 'Stock antes', 'Stock después', 'Técnico', 'Id técnico', 'Destino', 'Empresa', 'Comunidad', 'Detalle'],
  Tecnicos:    ['Id', 'Nombre', 'Activo', 'Acceso restringido', 'Alta'],
  Prestamos:   ['Id', 'Código', 'Producto', 'Técnico', 'Id técnico', 'Destino', 'Empresa', 'Comunidad', 'Salida', 'Abierto', 'Devuelto', 'Devuelto por'],
  Clientes:    ['Comunidad o cliente', 'Empresa', 'Origen', 'Alta', 'Alta por'],
  Proveedores: ['Proveedor', 'Empresas'],
};

/* ---------- Página ---------- */
function doGet(e) {
  const html = pagina_();
  const boot = { url: ScriptApp.getService().getUrl(), p: (e && e.parameter && e.parameter.p) || '' };
  const out = html.replace('/*__BOOT__*/', 'window.__BOOT=' + JSON.stringify(boot).split('<').join(String.fromCharCode(92) + 'u003c') + ';');
  return HtmlService.createHtmlOutput(out)
    .setTitle('Almacén Marcres')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
/** Une app_parte_1…N.html de la carpeta. Se guarda 10 minutos en caché para que abrir la app sea rápido. */
function pagina_() {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get('pag_n') || 0);
  if (n) {
    const keys = []; for (let i = 1; i <= n; i++) keys.push('pag_' + i);
    const got = cache.getAll(keys);
    if (keys.every(function (k) { return got[k] != null; })) return keys.map(function (k) { return got[k]; }).join('');
  }
  const partes = partes_();
  const put = { pag_n: String(partes.length) };
  partes.forEach(function (p, i) { put['pag_' + (i + 1)] = p.texto; });
  try { cache.putAll(put, 600); } catch (err) { /* si no cabe en caché, se lee de Drive cada vez */ }
  return partes.map(function (p) { return p.texto; }).join('');
}
function partes_() {
  const out = []; const it = folder_().getFiles();
  while (it.hasNext()) {
    const f = it.next(), m = /^app_parte_([0-9]+)[.]html$/.exec(f.getName());
    if (m && !f.isTrashed()) out.push({ n: Number(m[1]), file: f });
  }
  if (!out.length) throw new Error('No encuentro app_parte_1.html en la carpeta «Almacén Marcres».');
  out.sort(function (a, b) { return a.n - b.n; });
  return out.map(function (p) { return { n: p.n, file: p.file, texto: p.file.getBlob().getDataAsString('UTF-8') }; });
}
function archivo_(nombre) {
  const it = folder_().getFilesByName(nombre);
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) return f; }
  throw new Error('No encuentro ' + nombre + ' en la carpeta «Almacén Marcres».');
}
function md5_(bytes) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, bytes)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

/* ---------- Utilidades de hoja ---------- */
var SS_ = null;
function ss_() {
  if (SS_) return SS_;
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('no_instalado');
  return (SS_ = SpreadsheetApp.openById(id));
}
function sh_(name) { return ss_().getSheetByName(name); }
function plain_(v) { return v instanceof Date ? v.getTime() : v; }
function rows_(name) {
  const s = sh_(name), n = s.getLastRow(), cols = COLS[name];
  if (n < 2) return [];
  return s.getRange(2, 1, n - 1, cols.length).getValues().map(function (r, i) {
    const o = { _row: i + 2 };
    cols.forEach(function (k, j) { o[k] = plain_(r[j]); });
    return o;
  });
}
function lastRows_(name, max) {
  const s = sh_(name), n = s.getLastRow(), cols = COLS[name];
  if (n < 2) return [];
  const from = Math.max(2, n - max + 1);
  return s.getRange(from, 1, n - from + 1, cols.length).getValues().map(function (r) {
    const o = {};
    cols.forEach(function (k, j) { o[k] = plain_(r[j]); });
    return o;
  });
}
function cell_(v) { return (typeof v === 'string' && /^[=+@]/.test(v)) ? "'" + v : (v === undefined || v === null ? '' : v); }
/* Las fechas se leen como milisegundos (plain_); al volver a escribir la fila se guardan otra vez como fecha.
 * Antes se escribían como número y la hoja enseñaba «#VALUE!» en «Creado» (arreglado 4-11-2026). */
var DATE_KEYS_ = { fecha: 1, actualizado: 1, creado: 1, alta: 1, salida: 1, devuelto: 1 };
function toRow_(name, o) { return COLS[name].map(function (k) { var v = o[k]; if (DATE_KEYS_[k] && typeof v === 'number' && v > 1e11) v = new Date(v); return cell_(v); }); }
function append_(name, o) { sh_(name).appendRow(toRow_(name, o)); }
function write_(name, o) { sh_(name).getRange(o._row, 1, 1, COLS[name].length).setValues([toRow_(name, o)]); }
function bool_(v) { return v === true || v === 'TRUE' || v === 'true'; }
function str_(v, max) { return String(v === undefined || v === null ? '' : v).trim().slice(0, max || 300); }

function guard_(fn) {
  try { return fn(); }
  catch (e) {
    const m = String(e && e.message || e);
    if (m === 'busy' || m === 'auth' || m === 'tecnico' || m === 'no_instalado' || m === 'pin') return { err: m };
    console.error(e);
    return { err: 'server', msg: m };
  }
}
/* Un alta guarda producto, movimiento, altura y familia: todo bajo un solo candado y un solo flush (más rápido, 4-11-2026). */
var LOCK_DEPTH_ = 0;
function locked_(fn) {
  if (LOCK_DEPTH_ > 0) return fn();
  const l = LockService.getScriptLock();
  if (!l.tryLock(20000)) throw new Error('busy');
  LOCK_DEPTH_++;
  try { const r = fn(); SpreadsheetApp.flush(); return r; }
  finally { LOCK_DEPTH_--; l.releaseLock(); }
}
/* La lista de técnicos se lee una vez por llamada (antes, un alta la leía dos veces). */
var TEC_ROWS_ = null;
function techRow_(id) {
  if (!TEC_ROWS_) TEC_ROWS_ = rows_('Tecnicos');
  const t = TEC_ROWS_.filter(function (x) { return String(x.id) === String(id) && bool_(x.activo); })[0];
  if (!t) throw new Error('tecnico');
  return t;
}
/* PIN por técnico (Xavi, 26-10-2026). El móvil manda «id~sesión»; la sesión se da al escribir el PIN (pinLogin_ en api.gs).
 * Quien todavía no tiene PIN entra solo con el nombre, como antes, hasta que Xavi o Nicusor se lo pongan. */
function plainId_(id) { return String(id || '').split(/[~*]/)[0]; }
/* «Lista de técnico» (Xavi, 27-11-2026): Xavi o Nicusor apuntan en nombre de un técnico. El móvil manda «idTécnico*tokenAdmin»;
 * el movimiento queda a nombre del técnico y en Detalle «Lo apuntó …». */
var ACT_BY_ = null;
function tech_(id) {
  var raw = String(id || ''), tid = plainId_(raw), tk = raw.indexOf('~') > 0 ? raw.slice(raw.indexOf('~') + 1) : '';
  if (raw.indexOf('*') > 0) {
    var by = admin_(raw.slice(raw.indexOf('*') + 1));
    if (!gestor_(by)) throw new Error('auth');
    ACT_BY_ = by;
    return techRow_(tid);
  }
  var t = techRow_(tid), rec = pins_()[tid];
  if (!rec) return t;
  var c = CacheService.getScriptCache(), v = tk && c.get('tk_' + tk);
  if (!v || v !== tid + '|' + rec.split('|')[0]) throw new Error('pin');
  c.put('tk_' + tk, v, 21600);
  return t;
}
function dest_(d) {
  d = d || {};
  var o = d.tipo === 'almacen' ? { destino: 'almacen', empresa: '', comunidad: 'Almacén' }
    : d.tipo === 'furgoneta' ? { destino: 'furgoneta', empresa: str_(d.empresa, 40), comunidad: str_(d.comunidad || ('Furgoneta ' + str_(d.matricula, 20)), 200) }
    : { destino: 'comunidad', empresa: str_(d.empresa, 40), comunidad: str_(d.comunidad, 200) };
  // An administrativo can say who the material is for (technicians not using the app yet).
  if (str_(d.para, 200)) o.detalle = 'Para: ' + str_(d.para, 200);
  return o;
}
function logMove_(m, t, d) {
  const o = Object.assign({ fecha: new Date(), detalle: '' }, d || {}, m, { tecnico: t ? t.nombre : '', tecnicoId: t ? t.id : '' });
  if (ACT_BY_ && t && String(t.id) !== String(ACT_BY_.id)) o.detalle = [o.detalle, 'Lo apuntó ' + ACT_BY_.nombre].filter(String).join(' · ');
  append_('Movimientos', o);
}
function prodOut_(o) {
  return {
    codigo: String(o.codigo), nombre: String(o.nombre || ''), descripcion: String(o.descripcion || ''),
    ubicacion: String(o.ubicacion || ''), cantidad: Number(o.cantidad) || 0, minimo: Number(o.minimo) || 0,
    prestamo: bool_(o.prestamo), proveedor: String(o.proveedor || ''), foto: String(o.foto || ''),
  };
}
function findProd_(code) {
  code = String(code);
  return rows_('Productos').filter(function (p) { return String(p.codigo) === code; })[0] || null;
}
function loansOut_() {
  return rows_('Prestamos').filter(function (l) { return bool_(l.abierto); }).map(function (l) {
    return { id: String(l.id), codigo: String(l.codigo), producto: String(l.producto), tecnico: String(l.tecnico), tecnicoId: String(l.tecnicoId),
      destino: String(l.destino || ''), empresa: String(l.empresa || ''), comunidad: String(l.comunidad || ''), salida: Number(l.salida) || 0 };
  });
}
function techsOut_() {
  var pins = pins_(), ges = gestores_(), nm = normasHechas_(), dv = devs_();
  return rows_('Tecnicos').map(function (t) { return { id: String(t.id), nombre: String(t.nombre), activo: bool_(t.activo), restringido: bool_(t.restringido), pin: !!pins[String(t.id)], gestor: gestor_(t, ges), normas: nm[String(t.id)] || null, movil: dv[String(t.id)] ? dv[String(t.id)].at : 0 }; })
    .filter(function (t) { return t.nombre; });
}

/* ---------- Lectura ---------- */
function api_bootstrap() {
  return guard_(function () {
    const clientes = rows_('Clientes').map(function (c) { return { nombre: String(c.nombre), empresa: String(c.empresa || '') }; }).filter(function (c) { return c.nombre; });
    const proveedores = rows_('Proveedores').map(function (p) { return String(p.nombre); }).filter(String);
    return Object.assign(api_poll(), { clientes: clientes, proveedores: proveedores, url: ScriptApp.getService().getUrl(),
      hasPassword: !!PropertiesService.getScriptProperties().getProperty('PW_HASH') });
  });
}
function api_poll() {
  return guard_(function () {
    return { products: rows_('Productos').map(prodOut_), loans: loansOut_(), techs: techsOut_() };
  });
}
function api_productMoves(code) {
  return guard_(function () {
    return lastRows_('Movimientos', 3000).filter(function (m) { return String(m.codigo) === String(code); }).slice(-6).reverse();
  });
}

/* ---------- Stock ---------- */
function api_move(tecId, code, delta, dest) {
  return guard_(function () {
    const t = tech_(tecId); delta = Math.trunc(Number(delta));
    if (!delta) return { err: 'bad' };
    return locked_(function () {
      const p = findProd_(code); if (!p) return { err: 'gone' };
      const cur = Number(p.cantidad) || 0, next = cur + delta;
      if (next < 0) return { err: 'short', cur: cur };
      p.cantidad = next; p.actualizado = new Date(); p.actualizadoPor = t.nombre; write_('Productos', p);
      logMove_({ tipo: delta < 0 ? 'salida' : 'entrada', codigo: p.codigo, producto: p.nombre, delta: delta, antes: cur, despues: next }, t, dest_(dest));
      return { ok: true, cur: cur, next: next };
    });
  });
}
function api_lend(tecId, code, dest) {
  return guard_(function () {
    const t = tech_(tecId), d = dest_(dest);
    return locked_(function () {
      const p = findProd_(code); if (!p) return { err: 'gone' };
      const cur = Number(p.cantidad) || 0; if (cur < 1) return { err: 'none' };
      p.cantidad = cur - 1; p.actualizado = new Date(); p.actualizadoPor = t.nombre; write_('Productos', p);
      const loan = Object.assign({ id: Utilities.getUuid().slice(0, 8), codigo: p.codigo, producto: p.nombre, tecnico: t.nombre, tecnicoId: t.id, salida: Date.now(), abierto: true, devuelto: '', devueltoPor: '' }, d);
      append_('Prestamos', loan);
      logMove_({ tipo: 'prestamo', codigo: p.codigo, producto: p.nombre, delta: -1, antes: cur, despues: cur - 1 }, t, d);
      return { ok: true, cur: cur, next: cur - 1, loan: loan };
    });
  });
}
function api_return(tecId, loanId) {
  return guard_(function () {
    const t = tech_(tecId);
    return locked_(function () {
      const l = rows_('Prestamos').filter(function (x) { return String(x.id) === String(loanId); })[0];
      if (!l || !bool_(l.abierto)) return { err: 'done' };
      l.abierto = false; l.devuelto = Date.now(); l.devueltoPor = t.nombre; write_('Prestamos', l);
      const p = findProd_(l.codigo);
      if (!p) return { ok: true, gone: true };
      const cur = Number(p.cantidad) || 0;
      p.cantidad = cur + 1; p.actualizado = new Date(); p.actualizadoPor = t.nombre; write_('Productos', p);
      logMove_({ tipo: 'devolucion', codigo: p.codigo, producto: p.nombre, delta: 1, antes: cur, despues: cur + 1, detalle: 'Lo tenía ' + l.tecnico },
        t, { destino: String(l.destino || ''), empresa: String(l.empresa || ''), comunidad: String(l.comunidad || '') });
      return { ok: true, cur: cur, next: cur + 1 };
    });
  });
}

/* ---------- Productos ---------- */
function api_saveProduct(tecId, data, isNew) {
  return guard_(function () {
    const t = tech_(tecId);
    const f = {
      nombre: str_(data.nombre, 200), descripcion: str_(data.descripcion, 1000),
      ubicacion: SHELVES.indexOf(data.ubicacion) >= 0 ? data.ubicacion : '',
      prestamo: !!data.prestamo, proveedor: str_(data.proveedor, 200), foto: str_(data.foto, 100),
    };
    if (bool_(t.restringido) && data.minimo !== undefined) f.minimo = Math.max(0, Math.floor(Number(data.minimo) || 0));
    const cantidad = Math.max(0, Math.floor(Number(data.cantidad) || 0));
    if (!f.nombre) return { err: 'bad' };
    return locked_(function () {
      if (isNew) {
        const codigo = str_(data.codigo, 60).toUpperCase().replace(/ +/g, '-').replace(/[^A-Z0-9._~-]/g, '');
        if (!codigo) return { err: 'bad' };
        if (findProd_(codigo)) return { err: 'exists' };
        const p = Object.assign({ codigo: codigo, cantidad: cantidad, minimo: 0, creado: new Date(), creadoPor: t.nombre, actualizado: new Date(), actualizadoPor: t.nombre }, f);
        append_('Productos', p);
        logMove_({ tipo: 'alta', codigo: codigo, producto: f.nombre, delta: cantidad, antes: 0, despues: cantidad }, t);
        return { ok: true, product: prodOut_(p) };
      }
      const p = findProd_(data.codigo); if (!p) return { err: 'gone' };
      const labels = { nombre: 'nombre', descripcion: 'descripción', ubicacion: 'estante', foto: 'foto', minimo: 'stock mínimo', prestamo: 'préstamo', proveedor: 'proveedor' };
      const changed = Object.keys(f).filter(function (k) {
        return k === 'prestamo' ? bool_(p[k]) !== f[k] : k === 'minimo' ? (Number(p[k]) || 0) !== f[k] : String(p[k] || '') !== String(f[k] || '');
      });
      const cur = Number(p.cantidad) || 0;
      changed.forEach(function (k) { p[k] = f[k]; });
      if (cantidad !== cur) p.cantidad = cantidad;
      if (!changed.length && cantidad === cur) return { ok: true, product: prodOut_(p), same: true };
      p.actualizado = new Date(); p.actualizadoPor = t.nombre; write_('Productos', p);
      if (changed.length) logMove_({ tipo: 'edicion', codigo: p.codigo, producto: p.nombre, delta: 0, antes: cur, despues: cur, detalle: 'Cambió ' + changed.map(function (k) { return labels[k]; }).join(', ') }, t);
      if (cantidad !== cur) logMove_({ tipo: 'ajuste', codigo: p.codigo, producto: p.nombre, delta: cantidad - cur, antes: cur, despues: cantidad }, t);
      return { ok: true, product: prodOut_(p) };
    });
  });
}
function api_deleteProduct(tecId, code) {
  return guard_(function () {
    const t = tech_(tecId);
    return locked_(function () {
      const p = findProd_(code); if (!p) return { err: 'gone' };
      sh_('Productos').deleteRow(p._row);
      logMove_({ tipo: 'baja', codigo: p.codigo, producto: p.nombre, delta: -(Number(p.cantidad) || 0), antes: Number(p.cantidad) || 0, despues: 0 }, t);
      return { ok: true };
    });
  });
}
function api_toggleLoan(tecId, code, on) {
  return guard_(function () {
    const t = tech_(tecId);
    return locked_(function () {
      const p = findProd_(code); if (!p) return { err: 'gone' };
      if (!on && loansOut_().some(function (l) { return l.codigo === String(code); })) return { err: 'lent' };
      p.prestamo = !!on; p.actualizado = new Date(); p.actualizadoPor = t.nombre; write_('Productos', p);
      logMove_({ tipo: 'edicion', codigo: p.codigo, producto: p.nombre, delta: 0, antes: Number(p.cantidad) || 0, despues: Number(p.cantidad) || 0, detalle: on ? 'Pasó a préstamos' : 'Salió de préstamos' }, t);
      return { ok: true };
    });
  });
}
function api_addClient(tecId, nombre, empresa) {
  return guard_(function () {
    const t = tech_(tecId); nombre = str_(nombre, 200); empresa = str_(empresa, 40);
    if (!nombre) return { err: 'bad' };
    return locked_(function () {
      const k = nombre.toLowerCase();
      if (rows_('Clientes').some(function (c) { return String(c.nombre).toLowerCase() === k && String(c.empresa || '') === empresa; })) return { ok: true, same: true };
      append_('Clientes', { nombre: nombre, empresa: empresa, origen: 'app', alta: new Date(), altaPor: t.nombre });
      return { ok: true };
    });
  });
}
function api_uploadPhoto(tecId, base64) {
  return guard_(function () {
    tech_(tecId);
    const bytes = Utilities.base64Decode(String(base64).replace(/^data:[^,]+,/, ''));
    if (bytes.length > 4 * 1024 * 1024) return { err: 'too_large' };
    const folder = subfolder_('Fotos');
    const file = folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', 'foto-' + Date.now() + '.jpg'));
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return { ok: true, id: file.getId() };
  });
}

/* ---------- Acceso restringido ---------- */
function hash_(pw, salt) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + pw, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function restricted_(tecId) { const t = tech_(tecId); if (!bool_(t.restringido)) throw new Error('auth'); return t; }
function restrictedRow_(id) { const t = techRow_(id); if (!bool_(t.restringido)) throw new Error('auth'); return t; }
function token_(tecId) { const tk = Utilities.getUuid(); CacheService.getScriptCache().put('adm_' + tk, plainId_(tecId), 3600); return tk; }
function admin_(token) {
  const c = CacheService.getScriptCache(), id = token && c.get('adm_' + token);
  if (!id) throw new Error('auth');
  c.put('adm_' + token, id, 3600);   // mientras se use, no caduca
  return restrictedRow_(id);
}
function api_adminSetup(tecId, pw) {
  return guard_(function () {
    restricted_(tecId);
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty('PW_HASH')) return { err: 'exists' };
    if (String(pw).length < 6) return { err: 'short' };
    const salt = Utilities.getUuid();
    props.setProperties({ PW_SALT: salt, PW_HASH: hash_(pw, salt) });
    return { ok: true, token: token_(tecId) };
  });
}
function api_adminLogin(tecId, pw) {
  return guard_(function () {
    restricted_(tecId);
    const props = PropertiesService.getScriptProperties();
    if (!props.getProperty('PW_HASH')) return { err: 'nopw' };
    Utilities.sleep(400);
    if (hash_(pw, props.getProperty('PW_SALT')) !== props.getProperty('PW_HASH')) return { err: 'wrong' };
    return { ok: true, token: token_(tecId) };
  });
}
function api_adminChangePassword(token, pw) {
  return guard_(function () {
    admin_(token);
    if (String(pw).length < 6) return { err: 'short' };
    const salt = Utilities.getUuid();
    PropertiesService.getScriptProperties().setProperties({ PW_SALT: salt, PW_HASH: hash_(pw, salt) });
    return { ok: true };
  });
}
function api_history(token) {
  return guard_(function () {
    admin_(token);
    return { moves: lastRows_('Movimientos', 1000).reverse(), sheetUrl: ss_().getUrl() };
  });
}
function api_setMin(token, code, v) {
  return guard_(function () {
    admin_(token);
    return locked_(function () {
      const p = findProd_(code); if (!p) return { err: 'gone' };
      p.minimo = Math.max(0, Math.floor(Number(v) || 0)); write_('Productos', p);
      return { ok: true };
    });
  });
}
function api_recount(token, counts) {
  return guard_(function () {
    const t = admin_(token);
    return locked_(function () {
      let fixed = 0, same = 0;
      const prods = rows_('Productos');
      Object.keys(counts || {}).forEach(function (code) {
        const p = prods.filter(function (x) { return String(x.codigo) === code; })[0]; if (!p) return;
        const n = Math.max(0, Math.floor(Number(counts[code]) || 0)), cur = Number(p.cantidad) || 0;
        // También se apunta lo que coincide: así queda constancia de que se contó (Xavi, 5-11-2026).
        if (n === cur) { same++; logMove_({ tipo: 'recuento', codigo: p.codigo, producto: p.nombre, delta: 0, antes: cur, despues: n, detalle: 'Contado: coincide' }, t); return; }
        p.cantidad = n; p.actualizado = new Date(); p.actualizadoPor = t.nombre; write_('Productos', p);
        logMove_({ tipo: 'recuento', codigo: p.codigo, producto: p.nombre, delta: n - cur, antes: cur, despues: n }, t);
        fixed++;
      });
      return { ok: true, fixed: fixed, same: same };
    });
  });
}
function api_addTech(token, nombre) {
  return guard_(function () {
    gestorTok_(token); nombre = str_(nombre, 100);
    if (!nombre) return { err: 'bad' };
    return locked_(function () {
      const all = rows_('Tecnicos');
      const ex = all.filter(function (t) { return String(t.nombre).toLowerCase() === nombre.toLowerCase(); })[0];
      if (ex && bool_(ex.activo)) return { err: 'exists' };
      if (ex) { ex.activo = true; write_('Tecnicos', ex); return { ok: true }; }
      append_('Tecnicos', { id: 'tec-' + Utilities.getUuid().slice(0, 6), nombre: nombre, activo: true, restringido: false, alta: new Date() });
      return { ok: true };
    });
  });
}
function api_removeTech(token, id) {
  return guard_(function () {
    gestorTok_(token);
    return locked_(function () {
      const t = rows_('Tecnicos').filter(function (x) { return String(x.id) === String(id); })[0];
      if (!t) return { err: 'gone' };
      if (bool_(t.restringido)) return { err: 'restricted' };
      t.activo = false; write_('Tecnicos', t);
      return { ok: true };
    });
  });
}

/* ---------- Carpeta, copia diaria e instalación ---------- */
function folder_() { return DriveApp.getFolderById(CARPETA_ID); }
function subfolder_(name) {
  const f = folder_(), it = f.getFoldersByName(name);
  return it.hasNext() ? it.next() : f.createFolder(name);
}
/** Copia completa de la hoja cada día a las 17:00 (hora de Madrid) en la carpeta «Copias». Guarda las últimas 90. */
function copiaDiaria() {
  const d = Utilities.formatDate(new Date(), 'Europe/Madrid', 'yyyy-MM-dd');
  const copias = subfolder_('Copias');
  DriveApp.getFileById(ss_().getId()).makeCopy('Almacén Marcres - copia ' + d, copias);
  const files = []; const it = copias.getFiles();
  while (it.hasNext()) files.push(it.next());
  files.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  files.slice(90).forEach(function (f) { f.setTrashed(true); });
}

function instalar() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('SHEET_ID')) { console.log('Ya estaba instalado: ' + SpreadsheetApp.openById(props.getProperty('SHEET_ID')).getUrl()); return; }
  // 1) Comprobar que las partes de la página llegaron enteras.
  const partes = partes_();
  const malas = partes.filter(function (p, i) { return PARTES_MD5[i] && md5_(p.file.getBlob().getBytes()) !== PARTES_MD5[i]; });
  if (partes.length !== PARTES_MD5.length || malas.length)
    throw new Error('Alguna parte de la página no está bien (' + (malas.map(function (p) { return 'app_parte_' + p.n + '.html'; }).join(', ') || 'faltan partes') + '). Avisa a Claude.');
  // 2) Leer los datos iniciales.
  const leer = function (nombre) { return archivo_(nombre).getBlob().getDataAsString('UTF-8'); };
  const base = JSON.parse(leer('datos_productos.json').split('{{Q}}').join(String.fromCharCode(92, 34)));
  const data = {
    Productos: base.Productos || [], Tecnicos: base.Tecnicos || [], Movimientos: base.Movimientos || [], Prestamos: [],
    Clientes: JSON.parse(leer('datos_clientes_marcres.json')).map(function (n) { return { nombre: n, empresa: 'Marcres', origen: 'Holded' }; })
      .concat(JSON.parse(leer('datos_clientes_rivagua.json')).map(function (n) { return { nombre: n, empresa: 'Rivagua', origen: 'Holded' }; })),
    Proveedores: JSON.parse(leer('datos_proveedores.json')).map(function (x) { return { nombre: x[0], empresas: x[1] }; }),
  };
  const ss = SpreadsheetApp.create('Almacén Marcres - Datos');
  DriveApp.getFileById(ss.getId()).moveTo(folder_());
  ss.setSpreadsheetTimeZone('Europe/Madrid');
  const first = ss.getSheets()[0];
  Object.keys(COLS).forEach(function (name, i) {
    const s = i === 0 ? first.setName(name) : ss.insertSheet(name);
    const cols = COLS[name].length;
    s.getRange(1, 1, 1, cols).setValues([HEADERS[name]]).setFontWeight('bold').setBackground('#1597dc').setFontColor('#ffffff');
    s.setFrozenRows(1);
    COLS[name].forEach(function (k, j) { if (k === 'codigo' || k === 'id' || k === 'tecnicoId') s.getRange(1, j + 1, s.getMaxRows(), 1).setNumberFormat('@'); });
    const rows = (data[name] || []).map(function (o) {
      return COLS[name].map(function (k) {
        const v = o[k];
        if ((k === 'fecha' || k === 'actualizado' || k === 'creado' || k === 'alta') && typeof v === 'number') return new Date(v);
        return cell_(v);
      });
    });
    if (rows.length) s.getRange(2, 1, rows.length, cols).setValues(rows);
    s.autoResizeColumns(1, Math.min(cols, 4));
  });
  props.setProperty('SHEET_ID', ss.getId());
  subfolder_('Fotos'); subfolder_('Copias');
  ScriptApp.getProjectTriggers().forEach(function (tr) { if (tr.getHandlerFunction() === 'copiaDiaria') ScriptApp.deleteTrigger(tr); });
  ScriptApp.newTrigger('copiaDiaria').timeBased().atHour(17).everyDays(1).inTimezone('Europe/Madrid').create();
  console.log('Instalado: ' + data.Productos.length + ' productos, ' + data.Tecnicos.length + ' técnicos, ' + data.Clientes.length + ' comunidades, ' + data.Proveedores.length + ' proveedores. Hoja de datos: ' + ss.getUrl());
}

/**
 * Almacén Marcres — puerta de entrada para la página de GitHub.
 * La página https://marcresfacturacion-art.github.io/APPWEB-ALMACEN/ llama aquí con fetch (POST, texto JSON {fn, args}).
 * Añádelo como archivo nuevo en el mismo proyecto de Apps Script que Código.gs (Archivos + → Secuencia de comandos → «api»).
 *
 * Para que abra rápido, las listas se guardan un rato en la caché de Google y se rehacen tras cada cambio hecho desde la app.
 * Si se edita la hoja a mano, la app lo verá como mucho en 1 minuto (productos) o 2 minutos (técnicos).
 *
 * Contraseña fija de acceso restringido: si existe la propiedad ADMIN_PW (Configuración del proyecto →
 * Propiedades de la secuencia de comandos), esa es la contraseña en todos los móviles y no se puede cambiar desde la app.
 */
var TTL_INV_ = 60, TTL_TEC_ = 120, TTL_CLI_ = 1800;
var READS_ = { api_bootstrap: 1, api_poll: 1, api_techs: 1, api_productMoves: 1, api_history: 1, api_adminLogin: 1, api_catalog: 1, api_plate: 1, api_barSearch: 1, api_barIA: 1, api_ppList: 1, api_albRead: 1, api_albList: 1, api_pinLogin: 1, api_pinList: 1, api_adminEnter: 1, api_cuadList: 1, api_tgStatus: 1 };

function doPost(e) {
  var out;
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (req && (req.update_id !== undefined || req.message || req.edited_message)) return tgWebhook_(req);
    var fns = {
      api_bootstrap: fastBootstrap_, api_poll: fastPoll_, api_techs: api_techs,
      api_productMoves: productMoves_, api_move: api_move, api_lend: api_lend, api_return: api_return,
      api_saveProduct: saveProductUpper_, api_deleteProduct: api_deleteProduct, api_toggleLoan: api_toggleLoan,
      api_addClient: api_addClient, api_uploadPhoto: api_uploadPhoto, api_adminSetup: adminSetup_,
      api_adminLogin: adminLogin_, api_adminChangePassword: adminChangePassword_, api_history: history_,
      api_adminEnter: adminEnter_, api_moveMany: moveMany_,
      api_setMin: api_setMin, api_recount: api_recount, api_addTech: api_addTech, api_removeTech: api_removeTech,
      api_catalog: catalog_, api_catalogImport: catalogImport_, api_plate: plate_,
      api_setBarcode: setBarcode_, api_barSearch: barSearch_, api_barIA: barIA_, api_setBaldas: setBaldas_,
      api_ppList: ppList_, api_ppSave: ppSave_, api_ppDelete: ppDelete_, api_ppArrive: ppArrive_,
      api_albRead: albRead_, api_albSave: albSave_, api_albList: albList_,
      api_pinLogin: pinLogin_, api_setPin: setPin_, api_devReset: devReset_, api_acceptNormas: acceptNormas_, api_pinList: pinList_,
      api_cuadList: cuadList_, api_cuadAdd: cuadAdd_, api_cuadDone: cuadDone_, api_cuadDelete: cuadDelete_,
      api_tgConnect: tgConnect_, api_tgStatus: tgStatus_, api_tgTest: tgTest_
    };
    addShelves_();
    mayusculas_();
    fechas_();
    baldas11_();
    tecnicos13_();
    nombresFaciles_();
    borrarViejos1_();
    tgMaintain_();
    var fn = fns[req.fn];
    out = fn ? fn.apply(null, Array.isArray(req.args) ? req.args : []) : { err: 'bad', msg: 'función desconocida' };
    if (fn && !READS_[req.fn]) dropCache_(req.fn === 'api_addClient');
  } catch (err) {
    out = { err: 'server', msg: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out === undefined ? null : out)).setMimeType(ContentService.MimeType.JSON);
}

/* Estantes del Cuarto blanco (lo eléctrico y las bombas), además de los del almacén principal. */
var CB_SHELVES_ = ['cb_bombas', 'cb_cajas', 'cb_tapiado', 'cb_blanca', 'cb_blanco', 'cb_almblanco', 'cb_pq', 'cb_e1', 'cb_e2', 'cb_e3', 'cb_e4', 'cb_e5', 'cb_maq2', 'cb_pulidora', 'cb_el1', 'cb_el2', 'cb_laton2', 'cb_galv2', 'cb_fitting', 'cb_laton3', 'cb_cables', 'cb_pvc2', 'cb_importante', 'cb_torni', 'cb_mesapeq', 'cb_nuevo1', 'cb_nuevo2'];
function addShelves_() {
  CB_SHELVES_.forEach(function (k) { if (SHELVES.indexOf(k) < 0) SHELVES.push(k); });
}

/* Todo en MAYÚSCULAS (pedido de Xavi, 7-10-2026): nombre, descripción y proveedor de cada producto.
 * Lo nuevo se guarda ya en mayúsculas; lo que había se pasa una sola vez, la primera vez que alguien usa la app. */
function upper_(v) { return String(v == null ? '' : v).toLocaleUpperCase('es-ES'); }
function saveProductUpper_(tecId, data, isNew) {
  try { return locked_(function () { return saveProductIn_(tecId, data, isNew); }); }
  catch (e) { return guard_(function () { throw e; }); }
}
function saveProductIn_(tecId, data, isNew) {
  data = Object.assign({}, data || {});
  /* Dar de alta productos nuevos: solo administrativos (decisión 13-10-2026, por si los técnicos se equivocan). */
  if (isNew) { var who = guard_(function () { return { r: bool_(tech_(tecId).restringido) }; }); if (who.err) return who; if (!who.r) return { err: 'auth' }; }
  ['nombre', 'descripcion', 'proveedor'].forEach(function (k) { if (data[k] != null) data[k] = upper_(data[k]); });
  var r = api_saveProduct(tecId, data, isNew);
  if (r && r.ok && r.product && (data.nivel !== undefined || data.lado !== undefined)) {
    var code = r.product.codigo, nv = normNivel_(data.nivel), ld = LADOS_.indexOf(String(data.lado || '')) >= 0 ? String(data.lado) : '';
    var cur = nivRows_().filter(function (x) { return x[0] === code; })[0] || [];
    if (nv !== (normNivel_(cur[1]) || '') || ld !== (cur[3] || '')) { locked_(function () { setNivel_(code, nv, ld); }); r.same = false; }
    r.product.nivel = nv; r.product.lado = ld;
  }
  if (r && r.ok && r.product && data.familia !== undefined) {
    var fc = r.product.codigo, fv = FAMILIAS_.indexOf(String(data.familia || '')) >= 0 ? String(data.familia) : '';
    if (fv !== (famMap_()[fc] || '')) { locked_(function () { setFamilia_(fc, fv); }); r.same = false; }
    r.product.familia = fv;
  }
  return r;
}
/* ---------- Familia de cada producto (pedido de Xavi, 16-10-2026) ----------
 * Pestaña «Familias» de la hoja: [código del producto, familia]. La gestiona solo este archivo.
 * Las claves son las mismas que FAMILIAS en index.html. */
var FAM_SHEET_ = 'Familias', FAMILIAS_ = ['pvc', 'tubo', 'laton', 'galv', 'cobre', 'pe', 'valv', 'junta', 'torn', 'mang', 'cons', 'epi', 'medida', 'elec', 'cable', 'nivel', 'bombas', 'recambio', 'maq', 'otros'];
function famRows_() {
  var sh = sh_(FAM_SHEET_), n = sh ? sh.getLastRow() : 0;
  return n < 2 ? [] : sh.getRange(2, 1, n - 1, 2).getValues().map(function (r, i) { return [String(r[0]).trim(), String(r[1]).trim().toLowerCase(), i + 2]; })
    .filter(function (r) { return r[0]; });
}
function famMap_() { var o = {}; famRows_().forEach(function (r) { if (FAMILIAS_.indexOf(r[1]) >= 0) o[r[0]] = r[1]; }); return o; }
function setFamilia_(code, fam) {
  var ss = ss_(), sh = ss.getSheetByName(FAM_SHEET_);
  if (!sh) { if (!fam) return; sh = ss.insertSheet(FAM_SHEET_); sh.setFrozenRows(1); sh.getRange(1, 1, 1, 2).setValues([['Producto', 'Familia']]).setFontWeight('bold'); }
  var cur = famRows_().filter(function (r) { return r[0] === code; })[0];
  if (cur && fam) sh.getRange(cur[2], 2).setValue(fam);
  else if (cur) sh.deleteRow(cur[2]);
  else if (fam) sh.getRange(sh.getLastRow() + 1, 1, 1, 2).setValues([[code, fam]]);
}
/* ---------- Altura en el estante: arriba, en medio o abajo ----------
 * Pestaña «Niveles» de la hoja: [código del producto, nivel]. La gestiona solo este archivo. */
/* La balda se guarda como número: 1 = la de abajo. Cada estante tiene sus baldas (3 si no se dice otra cosa). */
var NIV_SHEET_ = 'Niveles', NIV_OLD_ = { abajo: '1', medio: '2', arriba: '3' }, LADOS_ = ['izq', 'centro', 'der'];
function normNivel_(v) { v = String(v == null ? '' : v).trim().toLowerCase(); if (NIV_OLD_[v]) return NIV_OLD_[v]; return /^([1-9]|1[0-2])$/.test(v) ? v : ''; }
function baldas_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('BALDAS') || '{}') || {}; } catch (e) { return {}; } }
/** Xavi dice cuántas baldas tiene un estante (de 2 a 12). */
/* Una vez (11-11-2026): Maquinaria y Cables tienen 9 baldas y PVC 2 tiene 11. */
function baldas11_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('BALDAS_V') === '1') return;
  var b = baldas_(); b.cb_tapiado = 9; b.cb_cables = 9; b.cb_pvc2 = 11;
  props.setProperty('BALDAS', JSON.stringify(b)); props.setProperty('BALDAS_V', '1');
}
function setBaldas_(token, shelf, n) {
  return guard_(function () {
    admin_(token);
    n = Math.floor(Number(n));
    if (SHELVES.indexOf(shelf) < 0 || !(n >= 2 && n <= 12)) return { err: 'bad' };
    var b = baldas_(); b[shelf] = n;
    PropertiesService.getScriptProperties().setProperty('BALDAS', JSON.stringify(b));
    return { ok: true, baldas: b };
  });
}
function nivRows_() {
  var sh = sh_(NIV_SHEET_), n = sh ? sh.getLastRow() : 0;
  return n < 2 ? [] : sh.getRange(2, 1, n - 1, 3).getValues().map(function (r, i) { return [String(r[0]).trim(), String(r[1]).trim().toLowerCase(), i + 2, String(r[2] || '').trim().toLowerCase()]; })
    .filter(function (r) { return r[0]; });
}
function nivMap_() { var o = {}; nivRows_().forEach(function (r) { var v = normNivel_(r[1]); if (v) o[r[0]] = v; }); return o; }
function ladoMap_() { var o = {}; nivRows_().forEach(function (r) { if (LADOS_.indexOf(r[3]) >= 0) o[r[0]] = r[3]; }); return o; }
function setNivel_(code, nivel, lado) {
  var ss = ss_(), sh = ss.getSheetByName(NIV_SHEET_), any = nivel || lado;
  if (!sh) {
    if (!any) return;
    sh = ss.insertSheet(NIV_SHEET_); sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, 3).setValues([['Producto', 'Balda (1 = abajo)', 'Lado']]).setFontWeight('bold');
  }
  var cur = nivRows_().filter(function (r) { return r[0] === code; })[0];
  if (cur && any) sh.getRange(cur[2], 2, 1, 2).setValues([[nivel, lado]]);
  else if (cur) sh.deleteRow(cur[2]);
  else if (any) sh.getRange(sh.getLastRow() + 1, 1, 1, 3).setValues([[code, nivel, lado]]);
}
function mayusculas_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('MAYUS_V') === '1') return;
  var l = LockService.getScriptLock();
  if (!l.tryLock(20000)) return;
  try {
    if (props.getProperty('MAYUS_V') === '1') return;
    var sh = sh_('Productos'), n = sh ? sh.getLastRow() : 0;
    if (n >= 2) {
      ['nombre', 'descripcion', 'proveedor'].forEach(function (k) {
        var col = COLS.Productos.indexOf(k) + 1; if (col < 1) return;
        var r = sh.getRange(2, col, n - 1, 1), v = r.getValues(), changed = false;
        v.forEach(function (row) { if (typeof row[0] === 'string' && row[0] !== upper_(row[0])) { row[0] = upper_(row[0]); changed = true; } });
        if (changed) r.setValues(v);
      });
      SpreadsheetApp.flush();
    }
    props.setProperty('MAYUS_V', '1');
    dropCache_(false);
  } finally { l.releaseLock(); }
}

/* Una sola vez: las fechas que se guardaron como número (milisegundos) vuelven a ser fechas en la hoja. */
function fechas_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('FECHAS_V') === '1') return;
  var l = LockService.getScriptLock();
  if (!l.tryLock(20000)) return;
  try {
    if (props.getProperty('FECHAS_V') === '1') return;
    Object.keys(COLS).forEach(function (name) {
      var sh = sh_(name), n = sh ? sh.getLastRow() : 0; if (n < 2) return;
      COLS[name].forEach(function (k, j) {
        if (!DATE_KEYS_[k]) return;
        var r = sh.getRange(2, j + 1, n - 1, 1), v = r.getValues(), changed = false;
        v.forEach(function (row) { if (typeof row[0] === 'number' && row[0] > 1e11) { row[0] = new Date(row[0]); changed = true; } });
        if (changed) r.setValues(v);
      });
    });
    SpreadsheetApp.flush();
    props.setProperty('FECHAS_V', '1');
  } finally { l.releaseLock(); }
}

/* Técnicos (pedido de Xavi, 13-10-2026), una sola vez: un solo apellido (fuera el de la madre),
 * altas de Vanesa Cano, Rebeca Gallego y Nicusor Roman, y acceso restringido para ellos tres,
 * Vanessa Caracuel, Cristhian Serna y Luis Crespo (Xavi ya lo tenía): en la app salen como «Administrativos».
 * Las bajas no se tocan. Todo es repetible sin efecto, así que la versión se puede subir si cambia la lista. */
var TEC13_NOMBRES_ = {
  'carlos alberto arboleda aguilar': 'Carlos Alberto Arboleda', 'christian ricardo salinas barahona': 'Christian Ricardo Salinas',
  'cristhian andres serna salazar': 'Cristhian Andres Serna', 'duvan antonio ruiz zuniga': 'Duvan Antonio Ruiz',
  'fernando dario camano codagnone': 'Fernando Dario Camaño', 'heliodoro lavara romero': 'Heliodoro Lavara',
  'ivan baudi cortes': 'Ivan Baudi', 'jose francisco garcia garcia': 'Jose Francisco Garcia', 'luis crespo morote': 'Luis Crespo',
  'marco antonio vallejo perez': 'Marco Antonio Vallejo', 'miguel huerta martinez': 'Miguel Huerta', 'ruben baudi cortes': 'Rubén Baudi',
  'ruben gonzalez vilaplana': 'Rubén Gonzalez', 'vanessa caracuel ferrer': 'Vanessa Caracuel', 'xavi alvarado alonso': 'Xavi Alvarado'
};
var TEC13_NUEVOS_ = ['Vanesa Cano', 'Rebeca Gallego', 'Nicusor Roman'];
var TEC13_RESTR_ = ['vanesa cano', 'rebeca gallego', 'nicusor roman', 'vanessa caracuel', 'cristhian andres serna', 'xavi alvarado', 'luis crespo'];
function fold13_(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function tecnicos13_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('TEC_V') === '13b') return;
  var l = LockService.getScriptLock();
  if (!l.tryLock(20000)) return;
  try {
    if (props.getProperty('TEC_V') === '13b') return;
    var all = rows_('Tecnicos');
    all.forEach(function (t) {
      var k = fold13_(t.nombre), nuevo = TEC13_NOMBRES_[k], changed = false;
      if (nuevo && bool_(t.activo)) { t.nombre = nuevo; changed = true; }
      if (bool_(t.activo) && TEC13_RESTR_.indexOf(fold13_(t.nombre)) >= 0 && !bool_(t.restringido)) { t.restringido = true; changed = true; }
      if (changed) write_('Tecnicos', t);
    });
    TEC13_NUEVOS_.forEach(function (n) {
      var ex = all.filter(function (t) { return fold13_(t.nombre) === fold13_(n); })[0];
      if (ex) { if (!bool_(ex.activo) || !bool_(ex.restringido)) { ex.activo = true; ex.restringido = true; write_('Tecnicos', ex); } return; }
      append_('Tecnicos', { id: 'tec-' + Utilities.getUuid().slice(0, 6), nombre: n, activo: true, restringido: true, alta: new Date() });
    });
    SpreadsheetApp.flush();
    props.setProperty('TEC_V', '13b');
    dropCache_(false);
  } finally { l.releaseLock(); }
}

/* Nombres fáciles para los técnicos (pedido de Xavi, 27-11-2026): nombre corto y claro para
 * los 108 productos iniciales (MAT-001..108). Una sola vez; sube NOMBRES_V si cambia el mapa.
 * Solo toca el nombre de los códigos del mapa; el resto de productos no se tocan. */
var NOMBRES_FACILES_ = {
  'MAT-001': 'ADHESIVO PVC -25 COLLAK 1000ML',
  'MAT-002': 'ADHESIVO PVC - 25 COLLAK 500ML',
  'MAT-003': 'ADHESIVO PVC CABEL 250ML',
  'MAT-004': 'ADHESIVO PVC CABEL 500ML',
  'MAT-005': 'ADHESIVO ESPECIAL PVC KEFREN 1000ML',
  'MAT-006': 'ADHESIVO PVC NEW AGE UNECOL 250ML',
  'MAT-007': 'ADHESIVO ESPECIAL PVC COLLAK 500ML',
  'MAT-008': 'ADHESIVO ESPECIAL PVC TANGIT 250G',
  'MAT-009': 'MASILLA UNIVERSAL AGUAPLAST 200ML',
  'MAT-010': 'PASTA DE UNION EXHAUSTIVA WALKER 140G',
  'MAT-011': 'MINI RODILLO DE ESPUMA NESPOLI',
  'MAT-012': 'MINI RODILLO DE ESPUMA VELOURUX',
  'MAT-013': 'GEL AISLANTE Y SELLADOR RAY TECH 1000G',
  'MAT-014': 'EMPALMES HERMÉTICOS DE RESINA HASTA 50MM²',
  'MAT-015': 'GEL AISLANTE Y SELLADOR RAY TECH 1000ML',
  'MAT-016': 'DISCOS CERAMICOS LATON ESE-23',
  'MAT-017': 'DESOXIDANTE TITAN 250ML',
  'MAT-018': 'ACIDO CITRICO CRISTAL ACOFARMA 250G',
  'MAT-019': 'MASILLA ANTICORROSIVA E IMPERMEABILIZANTE TOT-ROSC 200G',
  'MAT-020': 'DETECTOR DE RUIDO RODAMIENTOS',
  'MAT-021': 'MEDIDOR DE ENERGÍA NANOVIP',
  'MAT-022': 'MINI CINTA DE PERSIANA HERNANDO 6MTS',
  'MAT-023': 'CUERDA DE PERSIANA NIVEL 6MTS',
  'MAT-024': 'SOPORTE AISI 304 DN 100/150',
  'MAT-025': 'RADIAL ANGULAR MAKITA 230MM',
  'MAT-026': 'BOMBA DE AGUA PRINZE MH 125/5',
  'MAT-027': 'BOMBA DE AGUA PSH MINI 80',
  'MAT-028': 'BOMBA DE AGUA SYSTEM VE 121',
  'MAT-029': 'BOMBA DE AGUA DBM SBI 2',
  'MAT-030': 'BOMBA MULTICELULAR MULTI 20/5',
  'MAT-031': 'BOMBA MULTICELULAR ESPA MULTI 25/5',
  'MAT-032': 'BOMBA MULTICELULAR ESPA MULTI 35/4',
  'MAT-033': 'BOMBA MULTICELULAR ESPA MULTI 35/6',
  'MAT-034': 'BOMBA MULTICELULAR ESPA MULTI 35/5',
  'MAT-035': 'BOMBA MULTICELULAR ESPA MULTI 30/5',
  'MAT-036': 'BOMBA VERTICAL PRINZE MV10',
  'MAT-037': 'BOMBA VERTICAL INOX BPI 407',
  'MAT-038': 'BOMBA CAPRARI HCP4000 KAN 1000',
  'MAT-039': 'BOMBA BLOCH HX25M',
  'MAT-040': 'BOMBA SUMERGIBLE CAPRARI E5MX3/6',
  'MAT-041': 'BOMBA SUMERGIBLE CAPRARI E4XED35 (POZO 4")',
  'MAT-042': 'BOMBA MOTOR CAPRARI MCH42-8',
  'MAT-043': 'BOMBA DE AGUAS FECALES HVT-750F',
  'MAT-044': 'BOMBA SUMERGIBLE CAPRARI E4XED25',
  'MAT-045': 'BOMBA SUMERGIBLE CAPRARI KCM080',
  'MAT-046': 'BOMBA SUMERGIBLE CAPRARI KCW080',
  'MAT-047': 'BOMBA SUMERGIBLE FLYGT 3102',
  'MAT-048': 'ESCALERA ROJA GRIS DE 280 CM',
  'MAT-049': 'ESCALERA AMARILLA DE 280 CM',
  'MAT-050': 'ESCALERA NARANJA DE TIJERA 3 PELDAÑOS',
  'MAT-051': 'ESCALERA GRANDE GRIS',
  'MAT-052': 'MEZCLADORA DE MORTERO STANLEY FATMAX',
  'MAT-053': 'SIERRA SABLE ELECTRICA WESCO WS3660',
  'MAT-054': 'SIERRA SABLE ELECTRICA EINHELL TE-AP',
  'MAT-055': 'SIERRA DE CALAR DEXTER POWER IC570JS',
  'MAT-056': 'BOMBA DE COMPROBACIÓN HIDRÁULICA SUPER EGO',
  'MAT-057': 'TERRAJA ELÉCTRICA REMS AMIGOS 2',
  'MAT-058': 'LAMPARA PORTATIL DE TALLER',
  'MAT-059': 'JUEGO DE CABLES DE CARGA DE BATERIA',
  'MAT-060': 'EQUIPO DE SOLDADURA SOLTER SUPER DAVID',
  'MAT-061': 'PANTALLA DE SOLDAR DE MANO CLIMAX',
  'MAT-062': 'CAJA DE HERRAMIENTAS ROJA HILTI',
  'MAT-063': 'CAJA DE HERRAMIENTAS AZUL TISKAR',
  'MAT-064': 'SIERRA ELECTRICA BOSH',
  'MAT-065': 'CAJA DE MATERIAL ELÉCTRICO (FUSIBLES) AMARILLA',
  'MAT-066': 'BOMBA DE ENGRASE DE PALANCA ALYCO',
  'MAT-067': 'MAQUINA SOLDAR AWELCO INVERTER',
  'MAT-068': 'CAJA CON HERRAMIENTAS VARIAS IDEAL',
  'MAT-069': 'PISTOLA DE CALOR DE WESCO',
  'MAT-070': 'MEDIDOR DE VOLTAJE CIRCUTOR',
  'MAT-071': 'MAGÓHMETRO PEAKMETER',
  'MAT-072': 'MEDIDOR DE CALIDAD DE ENERGÍA HT',
  'MAT-073': 'CAJA DE HERRAMIENTAS CON MATERIAL DE PVC',
  'MAT-074': 'CAJA TAYG CON CORONAS Y MACHOS',
  'MAT-075': 'MAGÓHMETRO SUPER EGO (CAJA ROJA)',
  'MAT-076': 'ROTAMARTILLO METABO 2860 2 QUICK',
  'MAT-077': 'MÁSCARA PARA SOLDAR SOLTER',
  'MAT-078': 'PANTALLA TRANSPARENTE PROTECTORA CLÍMAX',
  'MAT-079': 'LENTES PROTECTORES BOLLÉ',
  'MAT-080': 'PAR DE PROTECTORA CODO/RODILLAS',
  'MAT-081': 'MACHOS DE ROSCAR ITZAR M3-M12',
  'MAT-082': 'CINTA MÉTRICA FISHER DAREX 20 M 13 MM',
  'MAT-083': 'CINTA MÉTRICA 30 M AZUL',
  'MAT-084': 'CINTA MÉTRICA 50 M KOMELEON',
  'MAT-085': 'CUERDA MÉTRICA AMARILLA',
  'MAT-086': 'CUERDA MÉTRICA IRWIN AZUL',
  'MAT-087': 'CAJA DE CORONAS GRIS PEQUEÑA',
  'MAT-088': 'CAJA DE CORONAS PEQUEÑA AMARILLA',
  'MAT-089': 'CAJA DE CORONAS MEDIANA ROJA',
  'MAT-090': 'JUEGO DE TOMA DE TIERRA LUX TOOLS 60-90MM',
  'MAT-091': 'CAJA BLANCA DE ELECTRODOS 25 X 300',
  'MAT-092': 'CAJA DE ELECTRODOS ARGON B 60',
  'MAT-093': 'CAJA DE ELECTRODOS OMNIA 46 25 X 350 MM',
  'MAT-094': 'CAJA DE VÁLVULA DE SEGURIDAD PN 40',
  'MAT-095': 'GRASA HILTI BOTE ROJO',
  'MAT-096': 'CAJA DE MATERIAL CHAR',
  'MAT-097': 'LÁMPARA DE SEÑALIZACIÓN BIPLAMP',
  'MAT-098': 'BOLSA CADENAS BLANCA Y ROJO',
  'MAT-099': 'CUADRO DE CONTROL GRUNDFOS CU 300',
  'MAT-100': 'ROLLO DE PAPEL DE LIJA CENTRO ROJO',
  'MAT-101': 'CAJA DE ROLLO DE PAPEL DE LIJA DE 38 MM',
  'MAT-102': 'FUENTE DE ALIMENTACIÓN 220V A 24V',
  'MAT-103': 'MARTILLO DEMOLEDOR ELÉCTRICO DESHI',
  'MAT-104': 'TERMOFUSORA DE TUBERÍA CAJA GRIS',
  'MAT-105': 'CARGADOR BATERÍA TAMEGA',
  'MAT-106': 'LUZ PORTÁTIL RINDER',
  'MAT-107': 'CONTADOR ELÉCTRICO SCHNEIDER LC1F185',
  'MAT-108': 'TIMBRE DE GRAN SONORIDAD PARA INTEMPERIE'
};
var NOMBRES_V_ = '1';
function nombresFaciles_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('NOMBRES_V') === NOMBRES_V_) return;
  var l = LockService.getScriptLock();
  if (!l.tryLock(20000)) return;
  try {
    if (props.getProperty('NOMBRES_V') === NOMBRES_V_) return;
    var sh = sh_('Productos'), n = sh ? sh.getLastRow() : 0;
    if (n >= 2) {
      var cCod = COLS.Productos.indexOf('codigo') + 1, cNom = COLS.Productos.indexOf('nombre') + 1;
      if (cCod >= 1 && cNom >= 1) {
        var cods = sh.getRange(2, cCod, n - 1, 1).getValues();
        var r = sh.getRange(2, cNom, n - 1, 1), v = r.getValues(), changed = false;
        for (var i = 0; i < cods.length; i++) {
          var code = String(cods[i][0]).trim(), nuevo = NOMBRES_FACILES_[code];
          if (nuevo) { nuevo = upper_(nuevo); if (v[i][0] !== nuevo) { v[i][0] = nuevo; changed = true; } }
        }
        if (changed) { r.setValues(v); SpreadsheetApp.flush(); }
      }
    }
    props.setProperty('NOMBRES_V', NOMBRES_V_);
    dropCache_(false);
  } finally { l.releaseLock(); }
}

/* ---------- Borrado único de materiales viejos (pedido de Xavi, 2-12-2026) ----------
 * Xavi reorganizó el almacén físicamente y lo recuenta desde cero. Marcó en el tablero
 * (fuera de la app) estos materiales para eliminar; aquí se borran UNA sola vez sus filas
 * de Productos, Niveles, Barras y Familias. No se tocan sus movimientos del historial. */
var BORRADOS_V_ = '1';
var BORRADOS_ = [
  'MAT-001', 'MAT-002', 'MAT-003', 'MAT-004', 'MAT-005', 'MAT-006', 'MAT-007', 'MAT-008', 'MAT-009', 'MAT-010', 'MAT-011', 'MAT-012',
  'MAT-013', 'MAT-014', 'MAT-015', 'MAT-016', 'MAT-017', 'MAT-018', 'MAT-019', 'MAT-020', 'MAT-022', 'MAT-023', 'MAT-024', 'MAT-030',
  'MAT-034', 'MAT-038', 'MAT-039', 'MAT-040', 'MAT-041', 'MAT-042', 'MAT-044', 'MAT-045', 'MAT-046', 'MAT-047', 'MAT-048', 'MAT-049',
  'MAT-050', 'MAT-051', 'MAT-052', 'MAT-056', 'MAT-059', 'MAT-061', 'MAT-062', 'MAT-063', 'MAT-065', 'MAT-066', 'MAT-068', 'MAT-073',
  'MAT-074', 'MAT-077', 'MAT-078', 'MAT-079', 'MAT-080', 'MAT-081', 'MAT-082', 'MAT-083', 'MAT-084', 'MAT-085', 'MAT-086', 'MAT-087',
  'MAT-088', 'MAT-089', 'MAT-090', 'MAT-091', 'MAT-092', 'MAT-093', 'MAT-094', 'MAT-095', 'MAT-096', 'MAT-097', 'MAT-098', 'MAT-099',
  'MAT-100', 'MAT-101', 'MAT-102', 'MAT-105', 'MAT-106', 'MAT-107', 'MAT-108', 'MAT-109', 'MAT-110', 'MAT-112', 'MAT-114', 'MAT-115',
  'MAT-116', 'MAT-117', 'MAT-118', 'MAT-119', 'MAT-120', 'MAT-123', 'MAT-124', 'MAT-125', 'MAT-126', 'MAT-127', 'MAT-128', 'MAT-129',
  'MAT-130', 'MAT-136', 'MAT-138', 'MAT-139', 'MAT-140', 'MAT-145', 'MAT-146', 'MAT-147', 'MAT-149', 'MAT-150', 'MAT-153', 'MAT-161',
  'MAT-162', 'MAT-163', 'MAT-164', 'MAT-165', 'MAT-166', 'MAT-167', 'MAT-168', 'MAT-169', 'MAT-170', 'MAT-171', 'MAT-173', 'MAT-174',
  'MAT-175', 'MAT-360', 'MAT-361', 'MAT-362', 'MAT-363', 'MAT-364', 'MAT-365', 'MAT-366', 'MAT-367', 'MAT-368', 'MAT-369', 'MAT-370'
];
function borrarViejos1_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('BORRADOS_V') === BORRADOS_V_) return;
  locked_(function () {
    if (props.getProperty('BORRADOS_V') === BORRADOS_V_) return;
    var set = {}; BORRADOS_.forEach(function (c) { set[String(c).trim().toUpperCase()] = true; });
    delRowsByCode_('Productos', 1, set);
    delRowsByCode_(NIV_SHEET_, 1, set);
    delRowsByCode_(BAR_SHEET_, 2, set);
    delRowsByCode_(FAM_SHEET_, 1, set);
    props.setProperty('BORRADOS_V', BORRADOS_V_);
  });
  dropCache_(false);
}
function delRowsByCode_(sheetName, codeCol, set) {
  var sh = sh_(sheetName); if (!sh) return;
  var n = sh.getLastRow(); if (n < 2) return;
  var vals = sh.getRange(2, codeCol, n - 1, 1).getValues(), rows = [];
  for (var i = 0; i < vals.length; i++) {
    var c = String(vals[i][0] == null ? '' : vals[i][0]).trim().toUpperCase();
    if (set[c]) rows.push(i + 2);
  }
  for (var j = rows.length - 1; j >= 0; j--) sh.deleteRow(rows[j]);
}

/** Solo la lista de técnicos: es lo primero que necesita la pantalla de entrada. */
function api_techs() {
  return guard_(function () { return { techs: cachedTechs_() }; });
}
function fastPoll_() {
  return guard_(function () {
    var inv = cachedInv_();
    return { products: inv.products, loans: inv.loans, barras: inv.barras || [], niveles: inv.niveles || {}, lados: inv.lados || {}, familias: inv.familias || {}, baldas: baldas_(), techs: cachedTechs_(), catVer: catVer_() };
  });
}
function fastBootstrap_() {
  return guard_(function () {
    var inv = cachedInv_(), cli = cachedCli_();
    return { products: inv.products, loans: inv.loans, barras: inv.barras || [], niveles: inv.niveles || {}, lados: inv.lados || {}, familias: inv.familias || {}, baldas: baldas_(), techs: cachedTechs_(), clientes: cli.clientes, proveedores: cli.proveedores,
      url: ScriptApp.getService().getUrl(), hasPassword: hasPassword_(), catVer: catVer_() };
  });
}

/** Movimientos de un producto: solo con la contraseña de acceso restringido. */
function productMoves_(code, token) {
  return guard_(function () { admin_(token); return api_productMoves(code); });
}

/* ---------- Contraseña ---------- */
function fixedPw_() { return PropertiesService.getScriptProperties().getProperty('ADMIN_PW'); }
function hasPassword_() { const p = PropertiesService.getScriptProperties(); return !!(p.getProperty('ADMIN_PW') || p.getProperty('PW_HASH')); }
/** Entra y devuelve ya el historial, para ahorrar una vuelta al servidor. Sin distinguir mayúsculas. */
function adminLogin_(tecId, pw) {
  return guard_(function () {
    restricted_(tecId);
    const fixed = fixedPw_();
    if (fixed) {
      if (String(pw || '').trim().toUpperCase() !== String(fixed).trim().toUpperCase()) { Utilities.sleep(300); return { err: 'wrong' }; }
    } else {
      const r = api_adminLogin(tecId, pw);
      if (!r || r.err) return r;
      return { ok: true, token: r.token, moves: lastRows_('Movimientos', 1000).reverse(), sheetUrl: ss_().getUrl() };
    }
    return { ok: true, token: token_(tecId), moves: lastRows_('Movimientos', 1000).reverse(), sheetUrl: ss_().getUrl() };
  });
}
/* Administrativos (Xavi, 13-11-2026): nombre + UNA contraseña igual para todos (propiedad ADMIN_PW, sin distinguir mayúsculas).
 * Da a la vez la sesión de la persona (como el PIN) y el acceso restringido: dentro ya no se pide otra contraseña.
 * Los técnicos siguen con su PIN. 6 fallos seguidos bloquean a esa persona 15 minutos. */
function adminEnter_(tecId, pw, dev) {
  return guard_(function () {
    var tid = plainId_(tecId), t = restrictedRow_(tid), c = CacheService.getScriptCache();
    var fails = Number(c.get('admf_' + tid)) || 0;
    if (fails >= 6) return { err: 'pinlock' };
    var props = PropertiesService.getScriptProperties(), fixed = fixedPw_(), ok;
    if (fixed) ok = String(pw || '').trim().toUpperCase() === String(fixed).trim().toUpperCase();
    else if (props.getProperty('PW_HASH')) ok = hash_(pw, props.getProperty('PW_SALT')) === props.getProperty('PW_HASH');
    else return { err: 'nopw' };
    if (!ok) { Utilities.sleep(300); c.put('admf_' + tid, String(fails + 1), 900); return { err: 'wrong', left: 5 - fails }; }
    c.remove('admf_' + tid);
    admDevAdd_(dev, tid);
    var rec = pins_()[tid], tk = Utilities.getUuid();
    c.put('tk_' + tk, tid + '|' + (rec ? rec.split('|')[0] : ''), 21600);
    return { ok: true, tk: tk, token: token_(tid), nombre: t.nombre };
  });
}
/* Historial de un mes (ym = '2026-11'). Sin mes, los 1000 últimos como antes. */
function history_(token, ym) {
  return guard_(function () {
    admin_(token);
    if (!/^\d{4}-\d{2}$/.test(String(ym || ''))) return api_history(token);
    var y = Number(ym.slice(0, 4)), m = Number(ym.slice(5)) - 1;
    var from = new Date(y, m, 1).getTime(), to = new Date(y, m + 1, 1).getTime();
    var moves = rows_('Movimientos').filter(function (r) { var f = Number(r.fecha) || 0; return f >= from && f < to; })
      .map(function (r) { delete r._row; return r; }).reverse();
    return { moves: moves, ym: ym, sheetUrl: ss_().getUrl() };
  });
}
/* «Sacar para un técnico» (lista del súper): todo de una vez, bajo un solo candado. Si de algo no queda bastante, no se saca nada. */
function moveMany_(tecId, items, dest) {
  return guard_(function () {
    var t = tech_(tecId), d = dest_(dest), sum = {}, order = [];
    (items || []).forEach(function (x) {
      var code = String(x && x.code || ''), delta = Math.trunc(Number(x && x.delta));
      if (!code || !delta) return;
      if (!(code in sum)) { sum[code] = 0; order.push(code); }
      sum[code] += delta;
    });
    if (!order.length || order.length > 150) return { err: 'bad' };
    return locked_(function () {
      var by = {}; rows_('Productos').forEach(function (p) { by[String(p.codigo)] = p; });
      var gone = order.filter(function (c) { return !by[c]; });
      if (gone.length) return { err: 'gone', codes: gone };
      var short = order.filter(function (c) { return (Number(by[c].cantidad) || 0) + sum[c] < 0; })
        .map(function (c) { return { code: c, cur: Number(by[c].cantidad) || 0 }; });
      if (short.length) return { err: 'short', items: short };
      var now = new Date(), next = {}, logs = [];
      order.forEach(function (c) {
        var p = by[c], cur = Number(p.cantidad) || 0, n = cur + sum[c];
        p.cantidad = n; p.actualizado = now; p.actualizadoPor = t.nombre; write_('Productos', p);
        logs.push(toRow_('Movimientos', Object.assign({ fecha: now, detalle: '' }, d,
          { tipo: sum[c] < 0 ? 'salida' : 'entrada', codigo: p.codigo, producto: p.nombre, delta: sum[c], antes: cur, despues: n },
          { tecnico: t.nombre, tecnicoId: t.id })));
        next[c] = n;
      });
      var s = sh_('Movimientos');
      s.getRange(s.getLastRow() + 1, 1, logs.length, logs[0].length).setValues(logs);
      return { ok: true, next: next };
    });
  });
}
function adminSetup_(tecId, pw) { return fixedPw_() ? { err: 'exists' } : api_adminSetup(tecId, pw); }
function adminChangePassword_(token, pw) { return fixedPw_() ? { err: 'fixed' } : api_adminChangePassword(token, pw); }

/* Si alguien cambia algo mientras se lee la hoja, esa lectura ya es vieja y no se guarda en la caché. */
function cver_() { return CacheService.getScriptCache().get('ver') || ''; }
function cachedTechs_() {
  var v = cget_('tec');
  if (!v) { var v0 = cver_(); v = techsOut_(); if (cver_() === v0) cput_('tec', v, TTL_TEC_); }
  return v;
}
function cachedInv_() {
  var v = cget_('inv');
  if (!v) { var v0 = cver_(); v = { products: rows_('Productos').map(prodOut_), loans: loansOut_(), barras: barRows_().map(function (r) { return [r[0], r[1]]; }), niveles: nivMap_(), lados: ladoMap_(), familias: famMap_() }; if (cver_() === v0) cput_('inv', v, TTL_INV_); }
  return v;
}
function cachedCli_() {
  var v = cget_('cli');
  if (!v) {
    v = {
      clientes: rows_('Clientes').map(function (c) { return { nombre: String(c.nombre), empresa: String(c.empresa || '') }; }).filter(function (c) { return c.nombre; }),
      proveedores: rows_('Proveedores').map(function (p) { return String(p.nombre); }).filter(String)
    };
    cput_('cli', v, TTL_CLI_);
  }
  return v;
}

/* Caché de Google: cada valor admite unos 100 KB, así que las listas largas se guardan en trozos. */
function cget_(k) {
  var c = CacheService.getScriptCache(), n = Number(c.get(k + '_n') || 0);
  if (!n) return null;
  var keys = []; for (var i = 0; i < n; i++) keys.push(k + '_' + i);
  var got = c.getAll(keys), s = '';
  for (var j = 0; j < keys.length; j++) { if (got[keys[j]] == null) return null; s += got[keys[j]]; }
  try { return JSON.parse(s); } catch (e) { return null; }
}
function cput_(k, obj, ttl) {
  try {
    var s = JSON.stringify(obj), put = {}, n = 0;
    for (var i = 0; i < s.length; i += 30000) { put[k + '_' + n] = s.slice(i, i + 30000); n++; }
    put[k + '_n'] = String(n);
    CacheService.getScriptCache().putAll(put, ttl);
  } catch (e) { /* sin caché, se lee la hoja cada vez */ }
}
function dropCache_(clientes) {
  var c = CacheService.getScriptCache();
  c.put('ver', String(Date.now()) + Math.random(), 21600);
  c.removeAll(clientes ? ['tec_n', 'inv_n', 'cli_n'] : ['tec_n', 'inv_n']);
}

/* ---------- Catálogo ----------
 * Todo lo que se vende o se usa (exportación de productos de Holded), esté o no en el almacén.
 * Vive en la pestaña «Catalogo» de la hoja. Solo Xavi lo carga, y solo él ve los precios. */
var CAT_SHEET_ = 'Catalogo';
var CAT_HEAD_ = ['SKU', 'Nombre', 'Descripción', 'Material', 'Precio compra', 'PVP sin IVA'];
function catVer_() {
  var c = CacheService.getScriptCache(), v = c.get('catver');
  if (v === null) { v = PropertiesService.getScriptProperties().getProperty('CAT_VER') || ''; c.put('catver', v, 21600); }
  return v;
}
function catRows_() {
  var v = cget_('cat');
  if (v) return v;
  var sh = sh_(CAT_SHEET_), n = sh ? sh.getLastRow() : 0;
  v = n < 2 ? [] : sh.getRange(2, 1, n - 1, CAT_HEAD_.length).getValues().map(function (r) {
    return [String(r[0]), String(r[1]), String(r[2]), String(r[3]), Number(r[4]) || 0, Number(r[5]) || 0];
  }).filter(function (r) { return r[0] && r[1]; });
  cput_('cat', v, 21600);
  return v;
}
/** Con la contraseña devuelve también precio de compra y PVP; sin ella, solo nombre, descripción y material. */
function catalog_(token) {
  return guard_(function () {
    var admin = false;
    if (token) { try { admin_(token); admin = true; } catch (e) { /* sin precios */ } }
    var rows = catRows_();
    return { ver: catVer_(), admin: admin, items: admin ? rows : rows.map(function (r) { return r.slice(0, 4); }) };
  });
}
/** Sustituye el catálogo entero por las filas del Excel de Holded: [sku, nombre, descripción, material, compra, pvp]. */
function catalogImport_(token, rows) {
  return guard_(function () {
    admin_(token);
    if (!Array.isArray(rows) || !rows.length) return { err: 'bad' };
    var seen = {}, out = [];
    rows.forEach(function (r) {
      if (!Array.isArray(r)) return;
      var sku = str_(r[0], 60).toUpperCase(), nombre = str_(r[1], 200);
      if (!sku || !nombre || seen[sku]) return;
      seen[sku] = 1;
      out.push([cell_(sku), cell_(nombre), cell_(str_(r[2], 500)), cell_(str_(r[3], 100)), Number(r[4]) || 0, Number(r[5]) || 0]);
    });
    if (!out.length) return { err: 'bad' };
    return locked_(function () {
      var ss = ss_(), sh = ss.getSheetByName(CAT_SHEET_) || ss.insertSheet(CAT_SHEET_);
      var n = sh.getLastRow();
      if (n > 0) sh.getRange(1, 1, n, CAT_HEAD_.length).clearContent();
      sh.getRange(1, 1, 1, CAT_HEAD_.length).setValues([CAT_HEAD_]).setFontWeight('bold');
      sh.getRange(2, 1, out.length, CAT_HEAD_.length).setValues(out);
      sh.setFrozenRows(1);
      var ver = String(Date.now());
      PropertiesService.getScriptProperties().setProperty('CAT_VER', ver);
      var c = CacheService.getScriptCache(); c.put('catver', ver, 21600); c.remove('cat_n');
      return { ok: true, n: out.length, ver: ver };
    });
  });
}

/* ---------- Foto de placa (solo Xavi) ----------
 * Lee la placa de características de una máquina con Gemini (Google AI Studio).
 * La clave se guarda SOLO aquí, en Configuración del proyecto → Propiedades de la secuencia de comandos:
 *   GEMINI_KEY   = la clave de Google AI Studio (nunca en GitHub ni en el chat)
 *   GEMINI_MODEL = opcional, por defecto gemini-flash-latest
 * Para dar el permiso de «conectarse a un servicio externo», ejecuta una vez probarGemini desde el editor. */
var PLATE_PROMPT_ = 'Es una foto de la placa de características de una máquina, bomba, motor o aparato eléctrico. ' +
  'Lee SOLO lo que se ve escrito en la placa, sin inventar nada. Si un dato no aparece, déjalo vacío. ' +
  'Responde en español con este JSON: {"marca":"","modelo":"","tipo":"bomba, motor, cuadro eléctrico...","referencia":"código o referencia del fabricante",' +
  '"numero_serie":"","potencia":"con unidades (kW, CV)","tension":"V","intensidad":"A","frecuencia":"Hz","caudal":"con unidades","altura":"con unidades",' +
  '"otros":"otros datos útiles de la placa en una línea","nombre":"nombre corto para el inventario en MAYÚSCULAS, tipo + marca + modelo, ej. BOMBA ESPA MULTI 35 5N",' +
  '"legible":true}. Pon "legible":false si la foto no deja leer la placa.';
/* Claves de AI Studio («AIza…») van a generativelanguage; las de Vertex en modo exprés («AQ.…») a aiplatform.
 * Se prueban por orden; si Google está saturado (500/503) se reintenta y se pasa al modelo ligero.
 * Si todo falla, el error dice qué contestó cada sitio, para poder arreglarlo. */
function callGemini_(parts, json, tools) {
  var p = PropertiesService.getScriptProperties(), key = String(p.getProperty('GEMINI_KEY') || '').trim();
  if (!key) return { err: 'nokey' };
  var model = p.getProperty('GEMINI_MODEL');
  var req = { contents: [{ role: 'user', parts: parts }], generationConfig: json && !tools ? { responseMimeType: 'application/json', temperature: 0 } : { temperature: 0 } };
  if (tools) req.tools = tools;   // con la búsqueda de Google no se puede pedir JSON directo
  var body = JSON.stringify(req);
  var GL = 'https://generativelanguage.googleapis.com/v1beta/models/', VX = 'https://aiplatform.googleapis.com/v1/publishers/google/models/';
  var gl = [GL + (model || 'gemini-flash-latest'), GL + 'gemini-flash-lite-latest'];
  var vx = [VX + (model || 'gemini-2.5-flash'), VX + 'gemini-2.5-flash-lite'];
  var ends = (/^AQ\./.test(key) ? vx.concat(gl) : gl.concat(vx)).map(function (u) { return u + ':generateContent'; });
  var errs = [], quota = false, keyBad = 0;
  for (var i = 0; i < ends.length; i++) {
    for (var t = 0; t < 2; t++) {
      var res = UrlFetchApp.fetch(ends[i], { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { 'x-goog-api-key': key }, payload: body });
      var code = res.getResponseCode(), txt = res.getContentText();
      if (code === 200) {
        var j = JSON.parse(txt), cand = (j.candidates && j.candidates[0]) || {}, c = cand.content;
        var web = ((cand.groundingMetadata && cand.groundingMetadata.groundingChunks) || []).map(function (g) { return g.web; }).filter(Boolean);
        return { ok: true, text: ((c && c.parts) || []).map(function (x) { return x.text || ''; }).join(''), sources: web };
      }
      if ((code === 500 || code === 503) && t === 0) { Utilities.sleep(1500); continue; }
      var msg = ''; try { msg = JSON.parse(txt).error.message || ''; } catch (e) { msg = txt.slice(0, 120); }
      errs.push(ends[i].replace(/^https:\/\/([^.]+)\..*\/models\/([^:]+).*$/, '$1 $2') + ' → ' + code + ' ' + String(msg).slice(0, 140));
      if (code === 429) quota = true;
      if (code === 400 || code === 401 || code === 403) { if (/API key|API_KEY|credential|unauth|permission|not valid/i.test(msg)) keyBad++; }
      break;
    }
  }
  if (quota) return { err: 'quota', msg: errs.join(' | ') };
  if (keyBad === ends.length) return { err: 'badkey', msg: errs.join(' | ') };
  return { err: 'gemini', msg: errs.join(' | ') };
}
function gemini_(base64) {
  var r = callGemini_([{ text: PLATE_PROMPT_ }, { inline_data: { mime_type: 'image/jpeg', data: base64 } }], true);
  if (!r.ok) return r;
  try { return { ok: true, data: JSON.parse(r.text.replace(/^```(?:json)?\s*|\s*```$/g, '')) }; } catch (e) { return { err: 'gemini', msg: 'respuesta no válida' }; }
}
function plate_(token, base64) {
  return guard_(function () {
    admin_(token);
    base64 = String(base64 || '').replace(/^data:[^,]+,/, '');
    if (!base64) return { err: 'bad' };
    if (base64.length > 6 * 1024 * 1024) return { err: 'too_large' };
    return gemini_(base64);
  });
}
/* ---------- Códigos de barras ----------
 * El código de barras del fabricante (EAN) de cada producto, en la pestaña «Barras»: [código de barras, código del producto, cuándo, quién].
 * Un producto puede tener varios (distintas marcas del mismo manómetro). Los números se guardan sin ceros delante,
 * así el mismo código leído como EAN-13 o como UPC-A es el mismo. */
var BAR_SHEET_ = 'Barras', BAR_HEAD_ = ['Código de barras', 'Producto', 'Añadido', 'Por'];
function barKey_(s) {
  s = String(s == null ? '' : s).trim().toUpperCase().replace(/\s+/g, '');
  return /^\d+$/.test(s) ? (s.replace(/^0+/, '') || '0') : s.replace(/[^A-Z0-9._\/+-]/g, '');
}
function barRows_() {
  var sh = sh_(BAR_SHEET_), n = sh ? sh.getLastRow() : 0;
  return n < 2 ? [] : sh.getRange(2, 1, n - 1, 2).getValues().map(function (r, i) { return [barKey_(r[0]), String(r[1]).trim(), i + 2]; })
    .filter(function (r) { return r[0] && r[1]; });
}
/** Asigna un código de barras a un producto. Sin producto lo quita (solo Xavi). */
function setBarcode_(tecId, bar, code) {
  return guard_(function () {
    var t = tech_(tecId), k = barKey_(bar);
    code = String(code || '').trim();
    if (!k || k.length < 4 || k.length > 40) return { err: 'bad' };
    if (!code && !bool_(t.restringido)) throw new Error('auth');
    return locked_(function () {
      var p = code ? findProd_(code) : null;
      if (code && !p) return { err: 'gone' };
      var ss = ss_(), sh = ss.getSheetByName(BAR_SHEET_);
      if (!sh) {
        sh = ss.insertSheet(BAR_SHEET_);
        sh.getRange(1, 1, 1, BAR_HEAD_.length).setValues([BAR_HEAD_]).setFontWeight('bold');
        sh.setFrozenRows(1); sh.getRange('A:B').setNumberFormat('@');
      }
      var cur = barRows_().filter(function (r) { return r[0] === k; })[0];
      if (code) {
        if (cur && cur[1] === code) return { ok: true, same: true, bar: k };
        if (cur && findProd_(cur[1])) return { err: 'taken', codigo: cur[1] };
        if (cur) sh.deleteRow(cur[2]);
        var row = sh.getLastRow() + 1;
        sh.getRange(row, 1, 1, 2).setNumberFormat('@');
        sh.getRange(row, 1, 1, 4).setValues([[k, code, new Date(), t.nombre]]);
        var q = Number(p.cantidad) || 0;
        logMove_({ tipo: 'edicion', codigo: p.codigo, producto: p.nombre, delta: 0, antes: q, despues: q, detalle: 'Añadió el código de barras ' + k }, t);
        return { ok: true, bar: k };
      }
      if (!cur) return { ok: true, bar: k };
      sh.deleteRow(cur[2]);
      var old = findProd_(cur[1]);
      if (old) { var n = Number(old.cantidad) || 0; logMove_({ tipo: 'edicion', codigo: old.codigo, producto: old.nombre, delta: 0, antes: n, despues: n, detalle: 'Quitó el código de barras ' + k }, t); }
      return { ok: true, bar: k };
    });
  });
}
/* Busca el código de barras en internet, sin IA (solo Xavi).
 * Mira los resultados de Google, Bing y DuckDuckGo y la base de datos gratuita UPCitemdb, y devuelve los títulos encontrados
 * para que Xavi toque el bueno. Lo encontrado se guarda 6 horas en la caché. */
function barSearch_(tecId, bar) {
  return guard_(function () {
    if (!bool_(tech_(tecId).restringido)) throw new Error('auth');   // la búsqueda en internet es solo para Xavi
    var k = String(bar || '').replace(/\s+/g, '');
    if (!/^\d{6,14}$/.test(k)) return { err: 'bad' };
    var cache = CacheService.getScriptCache(), hit = cache.get('bs3_' + k);
    if (hit) return JSON.parse(hit);
    var web = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'Accept-Language': 'es-ES,es;q=0.9' };
    var reqs = [
      { url: 'https://www.google.com/search?q=' + k + '&hl=es&gl=es&gbv=1&num=10', muteHttpExceptions: true, headers: web },
      { url: 'https://api.upcitemdb.com/prod/trial/lookup?upc=' + k, muteHttpExceptions: true, headers: { Accept: 'application/json' } },
      { url: 'https://www.bing.com/search?q=' + k + '&setlang=es&cc=ES', muteHttpExceptions: true, headers: web },
      { url: 'https://html.duckduckgo.com/html/?q=' + k + '&kl=es-es', muteHttpExceptions: true, headers: web }
    ];
    var res = UrlFetchApp.fetchAll(reqs), items = [], seen = {}, fails = [];
    var add = function (title, url, src, snippet) {
      title = text_(title); snippet = text_(snippet || '').slice(0, 240); url = String(url || '').slice(0, 300);
      if (title.length < 4) return;
      var key = title.toLowerCase().replace(/[^a-z0-9ñ]+/g, '');
      if (!key || seen[key]) return;
      seen[key] = 1;
      items.push({ title: title.slice(0, 200), url: url, src: src, snippet: snippet, n: items.length });
    };
    var NAMES = ['Google', 'UPCitemdb', 'Bing', 'DuckDuckGo'];
    var parsers = [
      function (t) {
        t.split(/<a href="\/url\?q=/).slice(1).forEach(function (p) {
          var u = /^([^"&]+)/.exec(p), h = /<h3[^>]*>([\s\S]*?)<\/h3>/.exec(p);
          if (u && h) add(h[1], decodeURIComponent(u[1]), 'Google', p.slice(h.index + h[0].length, h.index + h[0].length + 1500));
        });
      },
      function (t) {
        (JSON.parse(t).items || []).forEach(function (x) {
          add([x.brand, x.title].filter(Boolean).join(' ').replace(/^(\S+) \1 /i, '$1 '), (x.offers && x.offers[0] && x.offers[0].link) || '', 'UPCitemdb', (x.description || '') + ' ' + k);
        });
      },
      function (t) {
        t.split(/<li class="b_algo"/).slice(1).forEach(function (p) {
          var m = /<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(p); if (!m) return;
          var sn = /<p[^>]*>([\s\S]*?)<\/p>/.exec(p.slice(m.index));
          add(m[2], m[1].replace(/&amp;/g, '&'), 'Bing', sn ? sn[1] : '');
        });
      },
      function (t) {
        t.split(/class="result__a"/).slice(1).forEach(function (p) {
          var m = /href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(p); if (!m) return;
          var sn = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(p), u = m[1].replace(/&amp;/g, '&'), d = /[?&]uddg=([^&]+)/.exec(u);
          add(m[2], d ? decodeURIComponent(d[1]) : u, 'DuckDuckGo', sn ? sn[1] : '');
        });
      }
    ];
    res.forEach(function (r, i) {
      var code = r.getResponseCode();
      if (code !== 200) { fails.push(NAMES[i] + ' ' + code); return; }
      try { parsers[i](r.getContentText()); } catch (e) { fails.push(NAMES[i] + ' ilegible'); }
    });
    /* Como al principio: todo lo que sale, en el orden de los buscadores (Google primero). Solo se marca si lleva el código exacto. */
    items.forEach(function (x) {
      var all = (x.title + ' ' + x.snippet + ' ' + x.url).replace(/[\s.\-]/g, '');
      x.ean = all.indexOf(k) >= 0 || (k.length === 13 && k[0] === '0' && all.indexOf(k.slice(1)) >= 0);
    });
    var out = { ok: true, items: items.slice(0, 12).map(function (x) { return { title: x.title, url: x.url, src: x.src, snippet: x.snippet, ean: x.ean }; }), fails: fails };
    if (items.length) cache.put('bs3_' + k, JSON.stringify(out), 21600);
    return out;
  });
}
/* Último paso de la búsqueda por código de barras, solo si Google no lo encuentra: la IA (Gemini) busca en Google el número
 * y dice qué producto es. Solo Xavi. Usa la misma clave GEMINI_KEY que la foto de placa. */
var BAR_IA_PROMPT_ = 'Busca en Google el código de barras {EAN} (EAN/UPC) y dime qué producto es exactamente: marca, modelo y tipo. ' +
  'Contexto: la empresa instala y mantiene equipos electromecánicos para agua (bombas, válvulas, manómetros, tuberías, racores, cuadros eléctricos, depuración), ' +
  'así que es probable que sea algo de eso, pero no lo des por hecho. Solo vale si encuentras una página que tenga exactamente ese número; si no la encuentras, no inventes. ' +
  'Responde SOLO con JSON, sin texto alrededor: {"encontrado": true o false, "nombre": "marca, modelo y tipo, corto y en español", ' +
  '"descripcion": "una frase con los datos técnicos que salgan (potencia, medida, presión, tensión…)", "fuente": "dirección de la página donde sale el número"}';
function barIA_(tecId, bar) {
  return guard_(function () {
    if (!bool_(tech_(tecId).restringido)) throw new Error('auth');
    var k = String(bar || '').replace(/\s+/g, '');
    if (!/^\d{6,14}$/.test(k)) return { err: 'bad' };
    var cache = CacheService.getScriptCache(), hit = cache.get('bi_' + k);
    if (hit) return JSON.parse(hit);
    var r = callGemini_([{ text: BAR_IA_PROMPT_.replace('{EAN}', k) }], false, [{ google_search: {} }]);
    if (!r.ok) return r;
    var d = null;
    try { var m = /\{[\s\S]*\}/.exec(r.text); d = m && JSON.parse(m[0]); } catch (e) { d = null; }
    if (!d) return { err: 'gemini', msg: 'respuesta no válida' };
    var src = (r.sources || [])[0] || {};
    var out = { ok: true, item: d.encontrado && d.nombre ? { title: String(d.nombre).slice(0, 160), snippet: String(d.descripcion || '').slice(0, 300),
      url: String(d.fuente || src.uri || '').slice(0, 300), src: 'IA' } : null };
    cache.put('bi_' + k, JSON.stringify(out), 21600);
    return out;
  });
}
function text_(h) {
  return String(h || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(+n); })
    .replace(/\s+/g, ' ').trim();
}

/** Ejecútala una vez desde el editor: da el permiso y comprueba que la clave funciona. */
function probarGemini() {
  var r = callGemini_([{ text: 'Responde solo: OK' }], false);
  if (r.err === 'nokey') throw new Error('Falta la propiedad GEMINI_KEY en Configuración del proyecto → Propiedades de la secuencia de comandos.');
  if (r.err === 'badkey') throw new Error('Google no acepta la clave. Crea una nueva en aistudio.google.com y ponla en GEMINI_KEY. Detalle: ' + r.msg);
  if (r.err === 'quota') throw new Error('La clave funciona, pero hoy se ha pasado el uso gratuito.');
  if (r.err) throw new Error('Gemini no responde: ' + r.err + ' ' + (r.msg || ''));
  Logger.log('Clave de Gemini correcta. La foto de placa ya funciona.');
}

/* «Por pedir» (pedido de Xavi, 23-10-2026): la lista de lo que hay que pedir. Cada cosa lleva varias opciones
 * (proveedor, precio y una nota) y él elige dónde la pide, que no tiene por qué ser la más barata.
 * Por pedir → Pedido → Llegó; al llegar, si es un producto del almacén, puede sumarse al stock. Solo administrativos. */
var PP_SHEET_ = 'PorPedir';
var PP_COLS_ = ['id', 'nombre', 'codigo', 'cantidad', 'opciones', 'elegida', 'estado', 'nota', 'apuntado', 'apuntadoPor', 'pedido', 'pedidoPor', 'llego', 'llegoPor', 'sumado'];
var PP_HEAD_ = ['Id', 'Qué', 'Código', 'Cantidad', 'Opciones (proveedor y precio)', 'Elegida', 'Estado', 'Nota', 'Apuntado', 'Apuntado por', 'Pedido', 'Pedido por', 'Llegó', 'Llegó por', 'Sumado al stock'];
function ppSheet_() {
  var ss = ss_(), sh = ss.getSheetByName(PP_SHEET_);
  if (!sh) {
    sh = ss.insertSheet(PP_SHEET_);
    sh.getRange(1, 1, 1, PP_HEAD_.length).setValues([PP_HEAD_]).setFontWeight('bold');
    sh.setFrozenRows(1); sh.getRange('A:C').setNumberFormat('@');
  }
  return sh;
}
function ppRows_() {
  var sh = sh_(PP_SHEET_), n = sh ? sh.getLastRow() : 0;
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, PP_COLS_.length).getValues().map(function (r, i) {
    var o = { _row: i + 2 };
    PP_COLS_.forEach(function (k, j) { o[k] = plain_(r[j]); });
    return o;
  }).filter(function (o) { return o.id; });
}
function ppNum_(v) { return Number(String(v == null ? '' : v).replace(',', '.')) || 0; }
function ppOpts_(v) {
  var a;
  try { a = typeof v === 'string' ? JSON.parse(v || '[]') : v; } catch (e) { a = []; }
  return (Array.isArray(a) ? a : []).slice(0, 12).map(function (o) {
    return { p: upper_(str_(o && o.p, 80)), pr: Math.max(0, Math.round(ppNum_(o && o.pr) * 10000) / 10000), n: str_(o && o.n, 200) };
  }).filter(function (o) { return o.p; });
}
function ppOut_(o) {
  var el = o.elegida === '' || o.elegida == null ? -1 : Number(o.elegida);
  return {
    id: String(o.id), nombre: String(o.nombre || ''), codigo: String(o.codigo || ''), cantidad: Number(o.cantidad) || 0,
    opciones: ppOpts_(o.opciones), elegida: isNaN(el) ? -1 : el, estado: String(o.estado || 'porpedir'), nota: String(o.nota || ''),
    apuntado: Number(o.apuntado) || 0, apuntadoPor: String(o.apuntadoPor || ''), pedido: Number(o.pedido) || 0, pedidoPor: String(o.pedidoPor || ''),
    llego: Number(o.llego) || 0, llegoPor: String(o.llegoPor || ''), sumado: Number(o.sumado) || 0
  };
}
function ppWrite_(sh, o) {
  var row = PP_COLS_.map(function (k) { return cell_(k === 'opciones' ? JSON.stringify(ppOpts_(o.opciones)) : o[k]); });
  if (o._row) sh.getRange(o._row, 1, 1, row.length).setValues([row]);
  else { sh.appendRow(row); o._row = sh.getLastRow(); }
}
function ppList_(token) {
  return guard_(function () { admin_(token); return { items: ppRows_().map(ppOut_) }; });
}
/** Apunta o cambia una cosa (o varias, si llega una lista). Sin id es nueva. */
function ppSave_(token, data) {
  return guard_(function () {
    var t = admin_(token), list = Array.isArray(data) ? data.slice(0, 100) : [data || {}];
    return locked_(function () {
      var sh = ppSheet_(), all = ppRows_(), out = [];
      for (var i = 0; i < list.length; i++) {
        var d = list[i] || {}, nombre = upper_(str_(d.nombre, 200)), id = str_(d.id, 40);
        if (!nombre) return { err: 'bad' };
        var o = id ? all.filter(function (x) { return String(x.id) === id; })[0] : null;
        if (id && !o) return { err: 'gone' };
        if (o && String(o.estado) === 'llego') return { err: 'done' };
        if (!o) o = { id: 'pp-' + Utilities.getUuid().slice(0, 8), estado: 'porpedir', apuntado: new Date(), apuntadoPor: t.nombre, pedido: '', pedidoPor: '', llego: '', llegoPor: '', sumado: '' };
        o.nombre = nombre; o.codigo = str_(d.codigo, 40); o.cantidad = Math.max(0, ppNum_(d.cantidad));
        o.opciones = ppOpts_(d.opciones);
        var el = Math.trunc(Number(d.elegida));
        o.elegida = el >= 0 && el < o.opciones.length ? el : '';
        o.nota = str_(d.nota, 300);
        var est = d.estado === 'pedido' ? 'pedido' : 'porpedir';
        if (est === 'pedido' && String(o.estado) !== 'pedido') { o.pedido = new Date(); o.pedidoPor = t.nombre; }
        if (est === 'porpedir') { o.pedido = ''; o.pedidoPor = ''; }
        o.estado = est;
        ppWrite_(sh, o); all.push(o);
        out.push(ppOut_(o));
      }
      return { ok: true, item: out[0], items: out };
    });
  });
}
function ppDelete_(token, id) {
  return guard_(function () {
    admin_(token);
    return locked_(function () {
      var o = ppRows_().filter(function (x) { return String(x.id) === String(id); })[0];
      if (!o) return { ok: true };
      sh_(PP_SHEET_).deleteRow(o._row);
      return { ok: true };
    });
  });
}
/** Ha llegado: [{id, sumar, qty, pr}]. Si es un producto del almacén y sumar es true, suma qty al stock.
 * pr (opcional): el precio que pone el albarán; queda como precio de esa opción para las próximas veces. */
function ppArrive_(token, list) {
  return guard_(function () {
    var t = admin_(token);
    return locked_(function () { return ppArriveIn_(t, list, ''); });
  });
}
function ppArriveIn_(t, list, por) {
  list = Array.isArray(list) ? list.slice(0, 100) : [];
  var sh = ppSheet_(), all = ppRows_(), items = [], products = [];
  list.forEach(function (a) {
    var o = all.filter(function (x) { return String(x.id) === String(a && a.id); })[0];
    if (!o || String(o.estado) === 'llego') return;
    o.estado = 'llego'; o.llego = new Date(); o.llegoPor = t.nombre; o.sumado = '';
    if (!o.pedido) { o.pedido = o.llego; o.pedidoPor = t.nombre; }
    var opts = ppOpts_(o.opciones), el = o.elegida === '' ? -1 : Number(o.elegida), pick = opts[el];
    if (pick && ppNum_(a.pr) > 0) { pick.pr = Math.round(ppNum_(a.pr) * 10000) / 10000; o.opciones = opts; }
    var q = Math.trunc(ppNum_(a.qty)), p = a.sumar && o.codigo ? findProd_(o.codigo) : null;
    if (p && q > 0) {
      var cur = Number(p.cantidad) || 0;
      p.cantidad = cur + q; p.actualizado = new Date(); p.actualizadoPor = t.nombre; write_('Productos', p);
      logMove_({ tipo: 'entrada', codigo: p.codigo, producto: p.nombre, delta: q, antes: cur, despues: cur + q,
        detalle: por || ('Llegó el pedido' + (pick ? ' de ' + pick.p : '')) }, t, { destino: 'almacen', empresa: '', comunidad: 'Almacén' });
      o.sumado = q; products.push({ codigo: p.codigo, cantidad: cur + q });
    }
    ppWrite_(sh, o); items.push(ppOut_(o));
  });
  return { ok: true, items: items, products: products };
}

/* Albaranes (pedido de Xavi, 23-10-2026): foto del albarán → la IA gratuita (la misma clave GEMINI_KEY) lee proveedor,
 * número, fecha y líneas. Xavi lo revisa, lo cuadra con lo pedido (o con productos del almacén) y se guarda:
 * lo pedido pasa a «Llegó», se suma al stock y el albarán queda en la pestaña «Albaranes» con su foto en Drive. */
var ALB_SHEET_ = 'Albaranes';
var ALB_HEAD_ = ['Id', 'Fecha albarán', 'Proveedor', 'Número', 'Total', 'Líneas', 'Foto', 'Guardado', 'Por', 'Cuadrado'];
var ALB_PROMPT_ = 'Es una foto de un albarán (nota de entrega) de un proveedor de material de fontanería, electricidad, riego o bombas. ' +
  'Lee SOLO lo que pone, sin inventar nada. El cliente es Marcres o Rivagua: el proveedor es la empresa que emite el albarán. ' +
  'Responde en español con este JSON: {"proveedor":"","numero":"número de albarán","fecha":"AAAA-MM-DD",' +
  '"lineas":[{"ref":"referencia o código del artículo","descripcion":"","cantidad":0,"precio":0,"importe":0}],"total":0,"legible":true}. ' +
  'Una entrada en "lineas" por cada artículo. Cantidades y precios como números con punto decimal (0 si no aparecen); "precio" es el precio por unidad sin IVA. ' +
  'Pon "legible":false si la foto no deja leer el albarán.';
function albRead_(token, base64) {
  return guard_(function () {
    admin_(token);
    base64 = String(base64 || '').replace(/^data:[^,]+,/, '');
    if (!base64) return { err: 'bad' };
    if (base64.length > 7 * 1024 * 1024) return { err: 'too_large' };
    // Sin tope propio (Xavi, 23-10-2026: «si un día me llegan 15, que pueda»); el límite es el gratuito de Google, que no cobra.
    // Si algún día hace falta, la propiedad ALB_MAX pone un máximo de lecturas al día.
    var props = PropertiesService.getScriptProperties(), max = Number(props.getProperty('ALB_MAX')) || 0;
    var hoy = Utilities.formatDate(new Date(), 'Europe/Madrid', 'yyyy-MM-dd'), cnt = String(props.getProperty('ALB_DIA') || '').split('|');
    var n = cnt[0] === hoy ? Number(cnt[1]) || 0 : 0;
    if (max && n >= max) return { err: 'albmax', max: max };
    var r = callGemini_([{ text: ALB_PROMPT_ }, { inline_data: { mime_type: 'image/jpeg', data: base64 } }], true);
    if (!r.ok) return r;
    var data;
    try { data = JSON.parse(r.text.replace(/^```(?:json)?\s*|\s*```$/g, '')); }
    catch (e) { return { err: 'gemini', msg: 'respuesta no válida' }; }
    props.setProperty('ALB_DIA', hoy + '|' + (n + 1));
    return { ok: true, data: data, usados: n + 1, max: max };
  });
}
function albSheet_() {
  var ss = ss_(), sh = ss.getSheetByName(ALB_SHEET_);
  if (!sh) {
    sh = ss.insertSheet(ALB_SHEET_);
    sh.getRange(1, 1, 1, ALB_HEAD_.length).setValues([ALB_HEAD_]).setFontWeight('bold');
    sh.setFrozenRows(1); sh.getRange('A:A').setNumberFormat('@'); sh.getRange('D:D').setNumberFormat('@');
  }
  return sh;
}
function albLines_(v) {
  return (Array.isArray(v) ? v : []).slice(0, 80).map(function (l) {
    return { ref: str_(l && l.ref, 60), descripcion: upper_(str_(l && l.descripcion, 200)), cantidad: ppNum_(l && l.cantidad), precio: ppNum_(l && l.precio), cuadre: str_(l && l.cuadre, 200) };
  }).filter(function (l) { return l.descripcion || l.ref; });
}
/** d = {proveedor, numero, fecha, total, lineas, foto(base64)}; arrivals = lo pedido que llega; adds = [{codigo, qty}] productos del almacén. */
function albSave_(token, d, arrivals, adds) {
  return guard_(function () {
    var t = admin_(token); d = d || {};
    var prov = upper_(str_(d.proveedor, 120)), num = str_(d.numero, 60), fecha = str_(d.fecha, 20);
    var foto = '', b64 = String(d.foto || '').replace(/^data:[^,]+,/, '');
    if (b64) {
      var bytes = Utilities.base64Decode(b64);
      if (bytes.length > 6 * 1024 * 1024) return { err: 'too_large' };
      var name = ('Albarán ' + (prov || 'proveedor') + ' ' + (num || '') + ' ' + (fecha || Utilities.formatDate(new Date(), 'Europe/Madrid', 'yyyy-MM-dd'))).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
      var file = subfolder_('Albaranes').createFile(Utilities.newBlob(bytes, 'image/jpeg', name + '.jpg'));
      foto = file.getUrl();
    }
    var por = 'Albarán' + (prov ? ' de ' + prov : '') + (num ? ' nº ' + num : '');
    return locked_(function () {
      var r = ppArriveIn_(t, arrivals, por), products = r.products, sumados = 0;
      (Array.isArray(adds) ? adds.slice(0, 80) : []).forEach(function (a) {
        var q = Math.trunc(ppNum_(a && a.qty)), p = q > 0 ? findProd_(String(a.codigo || '')) : null;
        if (!p) return;
        var cur = Number(p.cantidad) || 0;
        p.cantidad = cur + q; p.actualizado = new Date(); p.actualizadoPor = t.nombre; write_('Productos', p);
        logMove_({ tipo: 'entrada', codigo: p.codigo, producto: p.nombre, delta: q, antes: cur, despues: cur + q, detalle: por }, t, { destino: 'almacen', empresa: '', comunidad: 'Almacén' });
        products.push({ codigo: p.codigo, cantidad: cur + q }); sumados++;
      });
      var id = 'alb-' + Utilities.getUuid().slice(0, 8), lines = albLines_(d.lineas);
      albSheet_().appendRow([id, fecha, cell_(prov), cell_(num), ppNum_(d.total) || '', JSON.stringify(lines), foto, new Date(), t.nombre, r.items.length + sumados]);
      return { ok: true, id: id, foto: foto, items: r.items, products: products };
    });
  });
}
function albList_(token) {
  return guard_(function () {
    admin_(token);
    var sh = sh_(ALB_SHEET_), n = sh ? sh.getLastRow() : 0;
    if (n < 2) return { items: [] };
    var from = Math.max(2, n - 59);
    var rows = sh.getRange(from, 1, n - from + 1, ALB_HEAD_.length).getValues();
    return { items: rows.reverse().map(function (r) {
      var lines = []; try { lines = JSON.parse(r[5] || '[]'); } catch (e) { }
      return { id: String(r[0]), fecha: r[1] instanceof Date ? Utilities.formatDate(r[1], 'Europe/Madrid', 'yyyy-MM-dd') : String(r[1] || ''), proveedor: String(r[2] || ''), numero: String(r[3] || ''),
        total: Number(r[4]) || 0, lineas: lines, foto: String(r[6] || ''), guardado: plain_(r[7]), por: String(r[8] || '') };
    }) };
  });
}

/* ---------- PIN de cada persona (Xavi, 26-10-2026) ----------
 * Solo Xavi Alvarado y Nicusor Roman ponen, cambian o quitan PIN y dan de alta o de baja técnicos.
 * Los PIN se guardan cifrados en las propiedades del script (PINS), no en la hoja. Desde el 26-10-2026 (pedido de Xavi)
 * se guarda también una copia legible en PINS_VER para que Xavi y Nicusor puedan verlos en Técnicos (api_pinList).
 * Cambiar el PIN de alguien cierra las sesiones que tenía abiertas. 4 fallos seguidos bloquean a esa persona 15 minutos. */
var GESTORES_ = ['xavi alvarado', 'nicusor roman'];
function foldName_(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function gestores_() {
  var list = String(PropertiesService.getScriptProperties().getProperty('GESTORES') || '').split(',').map(foldName_).filter(String);
  return list.length ? list : GESTORES_;
}
function gestor_(t, list) {
  list = list || gestores_();
  var n = foldName_(t && t.nombre);
  return list.some(function (g) { return n === g || n.indexOf(g + ' ') === 0; });
}
function gestorTok_(token) { var t = admin_(token); if (!gestor_(t)) throw new Error('auth'); return t; }
function pins_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('PINS') || '{}'); } catch (e) { return {}; } }
function pinLogin_(tecId, pin, dev) {
  return guard_(function () {
    var tid = plainId_(tecId), t = techRow_(tid), rec = pins_()[tid], c = CacheService.getScriptCache();
    if (!rec) {
      if (!devOk_(t, dev)) return { err: 'otherdev' };
      var tk0 = Utilities.getUuid(); c.put('tk_' + tk0, tid + '|', 21600); return { ok: true, tk: tk0, nopin: true };
    }
    var fails = Number(c.get('pinf_' + tid)) || 0;
    if (fails >= 4) return { err: 'pinlock' };
    var salt = rec.split('|')[0];
    Utilities.sleep(300);
    if (hash_(String(pin || '').trim(), salt) !== rec.split('|')[1]) {
      c.put('pinf_' + tid, String(fails + 1), 900);
      return { err: 'pinwrong', left: 3 - fails };
    }
    c.remove('pinf_' + tid);
    if (!devOk_(t, dev)) return { err: 'otherdev' };
    var tk = Utilities.getUuid(); c.put('tk_' + tk, tid + '|' + salt, 21600);
    return { ok: true, tk: tk, nombre: t.nombre };
  });
}
/* ---------- Un solo móvil por técnico (Xavi, 27-11-2026) ----------
 * Cada móvil guarda un número al azar (localStorage) y lo manda al entrar. La primera vez que un técnico entra,
 * ese móvil queda registrado (propiedad DEVS) y desde otro móvil u ordenador ya no puede entrar.
 * Los administrativos (Acceso restringido) entran desde donde quieran, y el móvil u ordenador donde un administrativo
 * ha entrado con la contraseña puede entrar también con la cuenta de cualquier técnico (para revisar o enseñarle),
 * sin que quede registrado como el móvil de ese técnico (propiedad ADMDEVS). Xavi y Nicusor lo liberan con
 * «Cambiar de móvil» en Técnicos (si cambia de móvil o borra los datos del navegador). */
function devs_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('DEVS') || '{}'); } catch (e) { return {}; } }
function devKey_(dev) { return String(dev || '').replace(/[^a-z0-9]/gi, '').slice(0, 40); }
function admDevs_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('ADMDEVS') || '{}'); } catch (e) { return {}; } }
function admDevAdd_(dev, tid) {
  dev = devKey_(dev); if (!dev) return;
  var all = admDevs_(); if (all[dev] && all[dev].t === tid) return;
  all[dev] = { t: tid, at: Date.now() };
  PropertiesService.getScriptProperties().setProperty('ADMDEVS', JSON.stringify(all));
}
function devOk_(t, dev) {
  if (bool_(t.restringido)) return true;
  dev = devKey_(dev);
  if (!dev) return true;   // móvil con la versión vieja de la app: entra y se registra cuando se actualice
  if (admDevs_()[dev]) return true;   // móvil u ordenador de un administrativo: entra y no se registra
  var tid = String(t.id), rec = devs_()[tid];
  if (rec && rec.d === dev) return true;
  if (rec) return false;
  return locked_(function () {
    var all = devs_();
    if (all[tid]) return all[tid].d === dev;
    all[tid] = { d: dev, at: Date.now() };
    PropertiesService.getScriptProperties().setProperty('DEVS', JSON.stringify(all));
    dropCache_();
    return true;
  });
}
/** Solo Xavi y Nicusor: borra el móvil registrado de un técnico; el siguiente móvil con el que entre queda como el suyo. */
function devReset_(token, tecId) {
  return guard_(function () {
    var g = gestorTok_(token), tid = plainId_(tecId), t = techRow_(tid);
    return locked_(function () {
      var all = devs_(); delete all[tid];
      PropertiesService.getScriptProperties().setProperty('DEVS', JSON.stringify(all));
      dropCache_();
      console.log('Móvil liberado de ' + t.nombre + ' por ' + g.nombre);
      return { ok: true, techs: techsOut_() };
    });
  });
}
function pinsVer_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('PINS_VER') || '{}'); } catch (e) { return {}; } }
/** Solo Xavi y Nicusor: los PIN de cada persona. Los puestos antes de guardar la copia legible salen vacíos. */
/** Recupera un PIN de 4 cifras a partir de su hash guardado (solo hay 10.000 posibles). Para ver los PIN
 * puestos antes de guardar la copia legible, sin que Xavi tenga que volver a ponerlos. */
function pinCrack_(rec) {
  var parts = String(rec || '').split('|'), salt = parts[0], want = parts[1];
  if (!salt || !want) return '';
  for (var i = 0; i < 10000; i++) {
    var d = ('000' + i).slice(-4);
    if (hash_(d, salt) === want) return d;
  }
  return '';
}
function pinList_(token) {
  return guard_(function () {
    gestorTok_(token);
    var all = pins_(), ver = pinsVer_(), out = {}, add = false;
    Object.keys(all).forEach(function (k) {
      if (!all[k]) { out[k] = ''; return; }
      if (!ver[k]) { var p = pinCrack_(all[k]); if (p) { ver[k] = p; add = true; } }   // viejo: recuperarlo y guardarlo
      out[k] = ver[k] || '';
    });
    if (add) PropertiesService.getScriptProperties().setProperty('PINS_VER', JSON.stringify(ver));
    return { pins: out };
  });
}
function pinOk_(pin) { return /^\d{4}$/.test(pin); }
/** pin vacío = quitar el PIN. */
function setPin_(token, tecId, pin) {
  return guard_(function () {
    var g = gestorTok_(token), tid = plainId_(tecId), t = techRow_(tid);
    pin = String(pin || '').trim();
    if (pin && !pinOk_(pin)) return { err: 'pinbad' };
    return locked_(function () {
      var props = PropertiesService.getScriptProperties(), all = pins_();
      // Cada PIN es de una sola persona (Xavi: «que no se pueda repetir»).
      if (pin) for (var k in all) {
        if (k === tid || !all[k]) continue;
        var pr = all[k].split('|');
        if (hash_(pin, pr[0]) === pr[1]) {
          var o = rows_('Tecnicos').filter(function (x) { return String(x.id) === k; })[0];
          if (o && bool_(o.activo)) return { err: 'pindup', quien: String(o.nombre) };
        }
      }
      var ver = pinsVer_();
      if (pin) { var salt = Utilities.getUuid().slice(0, 8); all[tid] = salt + '|' + hash_(pin, salt); ver[tid] = pin; }
      else { delete all[tid]; delete ver[tid]; }
      props.setProperties({ PINS: JSON.stringify(all), PINS_VER: JSON.stringify(ver) });
      CacheService.getScriptCache().remove('pinf_' + tid);
      dropCache_();
      console.log((pin ? 'PIN puesto a ' : 'PIN quitado a ') + t.nombre + ' por ' + g.nombre);
      return { ok: true, techs: techsOut_() };
    });
  });
}

/* ---------- Normas del almacén (Xavi, 26-10-2026) ----------
 * Cada técnico las lee y acepta en su primera entrada con PIN; queda una fila en la pestaña «Aceptaciones»
 * (fecha, persona y versión) como prueba. Si cambia la versión de las normas, se vuelven a pedir. */
var NORMAS_SHEET_ = 'Aceptaciones';
function normasHechas_() {
  var sh = sh_(NORMAS_SHEET_), out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(function (r) {
    var id = String(r[1] || ''); if (!id) return;
    out[id] = { v: String(r[3] || ''), fecha: r[0] instanceof Date ? r[0].getTime() : r[0] };
  });
  return out;
}
function acceptNormas_(tecId, version) {
  return guard_(function () {
    var t = tech_(tecId);
    version = str_(version, 20);
    if (!version) return { err: 'bad' };
    return locked_(function () {
      var ss = ss_(), sh = ss.getSheetByName(NORMAS_SHEET_);
      if (!sh) { sh = ss.insertSheet(NORMAS_SHEET_); sh.getRange(1, 1, 1, 4).setValues([['Fecha', 'Id', 'Nombre', 'Versión de las normas']]).setFontWeight('bold'); sh.setFrozenRows(1); sh.getRange('D:D').setNumberFormat('@'); }
      sh.appendRow([new Date(), String(t.id), cell_(String(t.nombre)), version]);
      dropCache_();
      return { ok: true, techs: techsOut_() };
    });
  });
}

/* ============================================================
 * CUADERNO + TELEGRAM (pedido de Xavi, 30-11-2026)
 * Un cuaderno para cualquier cosa (pedidos, tareas, notas). Se puede escribir
 * desde la app o desde el bot de Telegram. Cada día a las 7:40 (Europe/Madrid)
 * el bot manda el resumen: productos bajo mínimo + lo pendiente del cuaderno.
 * El token del bot va en la propiedad TELEGRAM_TOKEN (nunca en el código ni en el chat).
 * ============================================================ */
var CUAD_SHEET_ = 'Cuaderno';
var CUAD_COLS_ = ['id', 'texto', 'tipo', 'hecho', 'creado', 'creadoPor', 'origen'];
var CUAD_HEAD_ = ['Id', 'Qué', 'Tipo', 'Hecho', 'Creado', 'Creado por', 'Origen'];
function cuadSheet_() {
  var ss = ss_(), sh = ss.getSheetByName(CUAD_SHEET_);
  if (!sh) {
    sh = ss.insertSheet(CUAD_SHEET_);
    sh.getRange(1, 1, 1, CUAD_HEAD_.length).setValues([CUAD_HEAD_]).setFontWeight('bold');
    sh.setFrozenRows(1); sh.getRange('A:A').setNumberFormat('@');
  }
  return sh;
}
function cuadRows_() {
  var sh = sh_(CUAD_SHEET_), n = sh ? sh.getLastRow() : 0;
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, CUAD_COLS_.length).getValues().map(function (r, i) {
    var o = { _row: i + 2 }; CUAD_COLS_.forEach(function (k, j) { o[k] = plain_(r[j]); }); return o;
  }).filter(function (o) { return o.id; });
}
function cuadOut_(o) {
  return { id: String(o.id), texto: String(o.texto || ''), tipo: String(o.tipo || 'nota'),
    hecho: Number(o.hecho) || 0, creado: Number(o.creado) || 0, creadoPor: String(o.creadoPor || ''), origen: String(o.origen || 'app') };
}
/* Apunta una línea nueva (sin pedir token: lo usan la app y el bot). Devuelve el objeto o null. */
function cuadAddRaw_(texto, tipo, origen, por) {
  texto = str_(texto, 500); if (!texto) return null;
  tipo = (tipo === 'tarea' || tipo === 'pedir') ? tipo : 'nota';
  return locked_(function () {
    var sh = cuadSheet_();
    var o = { id: 'cu-' + Utilities.getUuid().slice(0, 8), texto: texto, tipo: tipo, hecho: '', creado: new Date(), creadoPor: str_(por, 80), origen: origen || 'app' };
    sh.appendRow(CUAD_COLS_.map(function (k) { return cell_(o[k]); }));
    o._row = sh.getLastRow();
    return o;
  });
}
function cuadList_(token) {
  return guard_(function () {
    admin_(token);
    var all = cuadRows_(), pend = [], done = [];
    all.forEach(function (o) { (o.hecho ? done : pend).push(o); });
    done.sort(function (a, b) { return (Number(b.hecho) || 0) - (Number(a.hecho) || 0); });
    return { items: pend.map(cuadOut_), hechos: done.slice(0, 40).map(cuadOut_) };
  });
}
function cuadAdd_(token, texto, tipo) {
  return guard_(function () {
    var t = admin_(token), o = cuadAddRaw_(texto, tipo, 'app', t.nombre);
    if (!o) return { err: 'bad' };
    return { ok: true, item: cuadOut_(o) };
  });
}
function cuadDone_(token, id, hecho) {
  return guard_(function () {
    admin_(token);
    return locked_(function () {
      var o = cuadRows_().filter(function (x) { return String(x.id) === String(id); })[0];
      if (!o) return { err: 'gone' };
      var col = CUAD_COLS_.indexOf('hecho') + 1;
      sh_(CUAD_SHEET_).getRange(o._row, col, 1, 1).setValues([[hecho === false ? '' : new Date()]]);
      return { ok: true };
    });
  });
}
function cuadDelete_(token, id) {
  return guard_(function () {
    admin_(token);
    return locked_(function () {
      var o = cuadRows_().filter(function (x) { return String(x.id) === String(id); })[0];
      if (!o) return { ok: true };
      sh_(CUAD_SHEET_).deleteRow(o._row);
      return { ok: true };
    });
  });
}

/* ---------- Telegram ---------- */
function tgToken_() { return String(PropertiesService.getScriptProperties().getProperty('TELEGRAM_TOKEN') || '').trim(); }
function tgChat_() { return String(PropertiesService.getScriptProperties().getProperty('TG_CHAT') || '').trim(); }
function tgApi_(method, payload) {
  var token = tgToken_(); if (!token) return { ok: false, error: 'notoken' };
  try {
    var res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(payload || {}), muteHttpExceptions: true });
    var j = JSON.parse(res.getContentText() || '{}'); return j;
  } catch (e) { return { ok: false, error: String(e) }; }
}
function tgSend_(text) {
  var chat = tgChat_(); if (!chat || !text) return false;
  var r = tgApi_('sendMessage', { chat_id: chat, text: String(text).slice(0, 4000), disable_web_page_preview: true });
  return !!(r && r.ok);
}
/* Mensajes que llegan al bot (webhook). Solo responde al dueño (el primero que escribe /start). */
function tgWebhook_(req) {
  var okOut = function () { return ContentService.createTextOutput('ok').setMimeType(ContentService.MimeType.TEXT); };
  try {
    /* Telegram reintenta el mismo update si no recibe un 200 limpio; sin esto se repetiría el mensaje.
       Cada update_id se procesa una sola vez (guardado en TG_LASTUPD, con candado para evitar carreras). */
    var uid = req.update_id;
    if (uid !== undefined) {
      var props = PropertiesService.getScriptProperties(), lock = LockService.getScriptLock(), fresh = false;
      try { lock.waitLock(8000); } catch (e) { return okOut(); }
      try {
        if (Number(uid) > Number(props.getProperty('TG_LASTUPD') || '0')) { props.setProperty('TG_LASTUPD', String(uid)); fresh = true; }
      } finally { lock.releaseLock(); }
      if (!fresh) return okOut();
    }
    var m = req.message || req.edited_message;
    if (m && m.text && m.chat) {
      var chatId = String(m.chat.id), text = String(m.text).trim(), owner = tgChat_();
      if (/^\/start\b/i.test(text)) {
        if (!owner) { PropertiesService.getScriptProperties().setProperty('TG_CHAT', chatId); owner = chatId; }
        tgApi_('sendMessage', { chat_id: chatId, text: chatId === owner
          ? '✅ Conectado. Escríbeme aquí lo que te pidan o lo que tengas que hacer y lo guardo en el cuaderno. Cada día a las 7:40 te mando el resumen. Escribe /resumen para verlo ahora.'
          : 'Este bot ya está en uso.' });
      } else if (!owner) {
        tgApi_('sendMessage', { chat_id: chatId, text: 'Escribe /start para empezar.' });
      } else if (chatId !== owner) {
        /* no es el dueño: no se guarda nada */
      } else if (/^\/(resumen|hoy)\b/i.test(text)) {
        tgApi_('sendMessage', { chat_id: chatId, text: buildDigest_() });
      } else if (/^\//.test(text)) {
        tgApi_('sendMessage', { chat_id: chatId, text: 'Para ver lo pendiente: /resumen. Para apuntar algo, escríbelo sin la barra.' });
      } else if (text) {
        cuadAddRaw_(text, 'nota', 'telegram', 'Telegram');
        tgApi_('sendMessage', { chat_id: chatId, text: '📝 Apuntado: ' + text });
      }
    }
  } catch (err) { /* nunca romper el webhook */ }
  return ContentService.createTextOutput('ok').setMimeType(ContentService.MimeType.TEXT);
}
/* Deja el webhook y el aviso diario puestos cuando hay token. Barato tras la 1ª vez (propiedades). */
function tgMaintain_() {
  try {
    var token = tgToken_(); if (!token) return;
    var props = PropertiesService.getScriptProperties(), url = '';
    try { url = ScriptApp.getService().getUrl() || ''; } catch (e) { url = ''; }
    if (url && props.getProperty('TG_HOOK') !== url) {
      var r = tgApi_('setWebhook', { url: url, allowed_updates: ['message', 'edited_message'], drop_pending_updates: true });
      if (r && r.ok) props.setProperty('TG_HOOK', url);
    }
    var want = props.getProperty('TG_HORA') || '7:40';
    if (props.getProperty('TG_TRIG') !== want) {
      ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'avisoDiario') ScriptApp.deleteTrigger(t); });
      var hm = String(want).split(':'), h = Math.min(23, Math.max(0, parseInt(hm[0], 10) || 7)), mi = Math.min(59, Math.max(0, parseInt(hm[1], 10) || 40));
      ScriptApp.newTrigger('avisoDiario').timeBased().everyDays(1).atHour(h).nearMinute(mi).inTimezone('Europe/Madrid').create();
      props.setProperty('TG_TRIG', want);
    }
  } catch (err) { /* si Telegram o los triggers fallan, la app sigue igual */ }
}
/* Botón «Conectar Telegram» (solo administrativos): fuerza a poner el webhook y el aviso. */
function tgConnect_(token) {
  return guard_(function () {
    admin_(token);
    if (!tgToken_()) return { err: 'notoken' };
    var props = PropertiesService.getScriptProperties();
    props.deleteProperty('TG_HOOK'); props.deleteProperty('TG_TRIG');
    tgMaintain_();
    var me = tgApi_('getMe', {});
    return { ok: true, bot: (me && me.ok && me.result) ? me.result.username : '', chat: !!tgChat_() };
  });
}
function tgStatus_(token) {
  return guard_(function () {
    admin_(token);
    var has = !!tgToken_(), bot = '';
    if (has) { var me = tgApi_('getMe', {}); bot = (me && me.ok && me.result) ? me.result.username : ''; }
    return { token: has, chat: !!tgChat_(), bot: bot };
  });
}
function tgTest_(token) {
  return guard_(function () {
    admin_(token);
    if (!tgToken_()) return { err: 'notoken' };
    if (!tgChat_()) return { err: 'nochat' };
    return { ok: tgSend_('🔔 Prueba del almacén: el aviso funciona. Cada día a las 7:40 te llegará el resumen.') };
  });
}
/* El resumen diario: productos bajo mínimo + lo pendiente del cuaderno. */
function buildDigest_() {
  var lines = ['🏭 Almacén Marcres — resumen de hoy', ''];
  var low = [];
  rows_('Productos').forEach(function (p) {
    var min = Number(p.minimo) || 0, q = Number(p.cantidad) || 0;
    if (min > 0 && q < min) low.push({ n: String(p.nombre || p.codigo), q: q, min: min });
  });
  low.sort(function (a, b) { return (a.q - a.min) - (b.q - b.min); });
  if (low.length) {
    lines.push('⚠️ Por debajo del mínimo (' + low.length + '):');
    low.slice(0, 40).forEach(function (x) { lines.push('• ' + x.n + ' — quedan ' + x.q + ' (mínimo ' + x.min + ')'); });
    if (low.length > 40) lines.push('… y ' + (low.length - 40) + ' más');
    lines.push('');
  }
  var pend = cuadRows_().filter(function (o) { return !o.hecho; });
  if (pend.length) {
    lines.push('📝 Tu cuaderno (' + pend.length + ' sin hacer):');
    pend.slice(0, 40).forEach(function (o) { lines.push('• ' + String(o.texto)); });
    if (pend.length > 40) lines.push('… y ' + (pend.length - 40) + ' más');
    lines.push('');
  }
  if (!low.length && !pend.length) lines.push('✅ Hoy no hay nada pendiente. ¡Buen día!');
  else lines.push('Cuando lo pidas o lo hagas, márcalo en la app o dímelo por aquí.');
  return lines.join('\n');
}
/* La ejecuta el disparador diario (7:40 Madrid). */
function avisoDiario() {
  try { if (tgToken_() && tgChat_()) tgSend_(buildDigest_()); } catch (e) { }
}
