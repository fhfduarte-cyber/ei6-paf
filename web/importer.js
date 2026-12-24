/* Reads the three source workbooks and returns the JSON the tool stores in the `datasets` table.
   Works on an ExcelJS workbook (browser or node). Nothing here touches the network. */
(function (root) {
  'use strict';
  const IN = 25.4, LB2KG = 2.20462;
  const r9 = n => Math.round(n * 1e9) / 1e9;
  const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  function val(c) {                       // ExcelJS cell value -> plain JS (formula results, rich text)
    let v = c && c.value;
    if (v && typeof v === 'object') {
      if ('result' in v) v = v.result;
      else if (v.richText) v = v.richText.map(t => t.text).join('');
      else if (v.text != null) v = v.text;
    }
    return v === undefined ? null : v;
  }
  const num = v => (typeof v === 'number' && isFinite(v)) ? v : null;
  function sheet(wb, name) {
    const ws = wb.getWorksheet(name);
    if (!ws) throw new Error('Sheet "' + name + '" not found');
    return ws;
  }
  const cell = (ws, r, c) => val(ws.getCell(r, c));

  /* ---------- Depreciation workbook (sheets PFR = blocks, PRD-N = rods, PDF-N = rounds) ----------
     Parameters are read by their LABEL in column A (so inserted rows do not break the import). Prices stay in $/lb, lengths in inches. */
  function findNum(ws, re, col, label) {
    for (let r = 1; r <= 80; r++) {
      const t = norm(cell(ws, r, 1));
      if (t && re.test(t)) {
        const v = num(cell(ws, r, col));
        if (v == null) throw new Error(label + ': the value next to "' + t + '" must be a number');
        return v;
      }
    }
    throw new Error(label + ': parameter not found (' + re + ')');
  }
  function findOpt(ws, re, col, dflt) {           // optional parameter: default when the label is absent (older workbooks)
    for (let r = 1; r <= 80; r++) { const t = norm(cell(ws, r, 1)); if (t && re.test(t)) { const v = num(cell(ws, r, col)); if (v == null) throw new Error('the value next to "' + t + '" must be a number'); return v; } }
    return dflt;
  }
  function p0Table(ws, re, label) {
    let hr = 0;
    for (let r = 1; r <= 40 && !hr; r++) if (re.test(norm(cell(ws, r, 1)))) hr = r;
    if (!hr) throw new Error(label + ': reference price table not found');
    const out = [];
    for (let r = hr + 1; r <= hr + 30; r++) {
      const a = num(cell(ws, r, 1)); if (a == null) break;
      const p = num(cell(ws, r, 2));
      if (p == null || p < 0) throw new Error(label + ' row ' + r + ': P0 must be a number');
      if (out.length && a <= out[out.length - 1][0]) throw new Error(label + ' row ' + r + ': the "from" column must be increasing');
      out.push([r9(a), r9(p)]);
    }
    if (!out.length) throw new Error(label + ': empty reference price table');
    return out;
  }
  const unit01 = (v, label) => { if (v < 0 || v > 1) throw new Error(label + ': must be between 0 and 1'); return r9(v); };
  /* v6: "Decay between plateaus" (1 = R falls linearly between the plateaus, 0 = steps). A workbook without it (v5) keeps the steps. */
  function ramp(ws, name) {
    for (let r = 1; r <= 80; r++) {
      const t = norm(cell(ws, r, 1));
      if (t && /^Decay between plateaus/i.test(t)) { const v = num(cell(ws, r, 2)); if (v == null) throw new Error(name + ': the value next to "' + t + '" must be 0 or 1'); return v === 1 ? 1 : 0; }
    }
    return null;
  }
  function lenSheet(wb, name) {
    const ws = sheet(wb, name), g = (re, col) => r9(findNum(ws, re, col || 2, name));
    const p = {
      p0: p0Table(ws, /^OD from/i, name), lnom: g(/^Nominal length/i),
      ra: unit01(g(/^A\s*[–-]/, 3), name + ' R_A'), rb: unit01(g(/^B\s*[–-]/, 3), name + ' R_B'), rmin: unit01(g(/^C\s*[–-]/, 3), name + ' R_min'),
      xa: g(/^X_A/i), xb: g(/^X_B/i), floor: g(/^Floor/i), ageDays: g(/^Age threshold/i), raAged: unit01(g(/^R_A if aged/i), name + ' R_A aged'),
      ramp: ramp(ws, name), remL: g(/REMNANT \(in\)/i), remV: g(/^Remnant value/i), scrL: g(/SCRAP \(in\)/i), scrV: g(/^Scrap value/i), w: unit01(g(/^Weight of the SMALLER/i), name + ' collar weight'),
    };
    if (!(p.lnom > 0)) throw new Error(name + ': nominal length must be positive');
    if (!(p.xb > 0 && p.xb < p.xa && p.xa <= 1)) throw new Error(name + ': need 0 < X_B < X_A ≤ 1');
    if (!(p.scrL < p.remL)) throw new Error(name + ': the scrap threshold must be lower than the remnant threshold');
    return p;
  }
  function blockSheet(wb) {
    const name = 'PFR', ws = sheet(wb, name), g = (re, col) => r9(findNum(ws, re, col || 2, name));
    const p = {
      p0: p0Table(ws, /^Width from/i, name), vnom: g(/^Nominal block volume/i),
      ra: unit01(g(/^A\s*[–-]/, 3), name + ' R_A'), rb: unit01(g(/^B\s*[–-]/, 3), name + ' R_B'), rmin: unit01(g(/^C\s*[–-]/, 3), name + ' R_min'),
      va: g(/^V_A/i), vb: g(/^V_B/i), floor: g(/^Floor/i), bulk: g(/^Bulk plate/i),
      ramp: ramp(ws, name), remT: r9(findOpt(ws, /REMNANT \(in\)/i, 2, 0)), remW: r9(findOpt(ws, /^Piece weight below which a piece is REMNANT/i, 2, 0)),
      remV: g(/^Remnant value/i), scrT: g(/SCRAP \(in\)/i), scrW: r9(findOpt(ws, /^Piece weight below which a piece is SCRAP/i, 2, 0)), scrV: g(/^Scrap value/i),
    };
    if (!(p.vnom > 0)) throw new Error(name + ': nominal volume must be positive');
    if (!(p.vb > 0 && p.vb < p.va && p.va <= 1)) throw new Error(name + ': need 0 < V_B < V_A ≤ 1');
    if (p.remT > 0 && !(p.scrT < p.remT)) throw new Error(name + ': the scrap thickness must be lower than the remnant thickness');
    if (p.remW > 0 && !(p.scrW < p.remW)) throw new Error(name + ': the scrap weight must be lower than the remnant weight');
    if (!(p.remT > 0 || p.remW > 0)) throw new Error(name + ': no remnant rule found (thickness "REMNANT (in)" or piece weight "REMNANT (lb)")');
    return p;
  }
  /* v7: ISO sheet (blocks of isostatic graphite). P0 comes from a GRADE table (text keys), remnant / scrap values are shares of P0. */
  function gradeTable(ws) {
    let hr = 0;
    for (let r = 1; r <= 40 && !hr; r++) if (/^Grade$/i.test(norm(cell(ws, r, 1))) && /^P0/i.test(norm(cell(ws, r, 2)))) hr = r;
    if (!hr) throw new Error('ISO: reference price table by grade not found');
    const out = [];
    for (let r = hr + 1; r <= hr + 40; r++) {
      const g = norm(cell(ws, r, 1)); if (!g) break;
      const p = num(cell(ws, r, 2));
      if (p == null || p < 0) throw new Error('ISO row ' + r + ': P0 must be a number');
      out.push([g, r9(p)]);
    }
    if (!out.length || !/^ISO$/i.test(out[0][0])) throw new Error('ISO: the first grade row must be "ISO" (the default price)');
    return out;
  }
  function isoSheet(wb) {
    const name = 'ISO', ws = sheet(wb, name), g = (re, col) => r9(findNum(ws, re, col || 2, name));
    const p = {
      grades: gradeTable(ws), vnom: g(/^Nominal block volume/i),
      ra: unit01(g(/^A\s*[–-]/, 3), name + ' R_A'), rb: unit01(g(/^B\s*[–-]/, 3), name + ' R_B'), rmin: unit01(g(/^C\s*[–-]/, 3), name + ' R_min'),
      va: g(/^V_A/i), vb: g(/^V_B/i), floor: g(/^Floor/i), ageDays: g(/^Age threshold/i), raAged: unit01(g(/^R_A if aged/i), name + ' R_A aged'),
      ramp: ramp(ws, name), remW: g(/^Piece weight below which a piece is REMNANT/i), remV: unit01(g(/^Remnant value/i), name + ' remnant value'),
      scrT: g(/^Thickness below which a piece is SCRAP/i), scrW: g(/^Piece weight below which a piece is SCRAP/i), scrV: unit01(g(/^Scrap value/i), name + ' scrap value'),
    };
    if (!(p.vnom > 0)) throw new Error(name + ': nominal volume must be positive');
    if (!(p.vb > 0 && p.vb < p.va && p.va <= 1)) throw new Error(name + ': need 0 < V_B < V_A ≤ 1');
    if (!(p.scrW < p.remW)) throw new Error(name + ': the scrap weight must be lower than the remnant weight');
    return p;
  }
  function devaluation(wb, srcName) {
    const out = { source: srcName || 'Depreciation workbook', version: 6, blocks: blockSheet(wb), rods: lenSheet(wb, 'PRD-N'), rounds: lenSheet(wb, 'PDF-N') };
    if ([out.blocks, out.rods, out.rounds].some(q => q.ramp == null)) { out.version = 5; [out.blocks, out.rods, out.rounds].forEach(q => { if (q.ramp == null) q.ramp = 0; }); }
    if (wb.getWorksheet('ISO')) { out.iso = isoSheet(wb); if (out.iso.ramp == null) out.iso.ramp = 0; out.version = 7; }   // v7 = piece-weight remnant / scrap rules + ISO sheet
    else if (out.blocks.remW > 0 || out.blocks.scrW > 0) out.version = 7;
    return out;
  }


  /* ---------- Machining price list ("2026 Master Price List") ---------- */
  const NUM = '(\\d+(?:\\.\\d+)?)';
  function dims(name, n) {
    const sep = '\\s*(?:"|\u201d)?\\s*[xX\u00d7]\\s*';
    const m = new RegExp('^\\s*(?:[A-Za-z]{1,3}\\s+)?' + Array(n).fill(NUM).join(sep)).exec(name);
    return m ? m.slice(1).map(Number) : null;
  }
  function prices(wb) {
    const ws = sheet(wb, '2026 Master Price List');
    const secs = {}; let cur = null, cols = null;
    ws.eachRow((row, r) => {
      const a = norm(val(row.getCell(1))), b = norm(val(row.getCell(2)));
      if (b === 'Pieces Available') {
        cur = a; secs[cur] = [];
        cols = { w: 3, p: 5 };
        cols.f = 4;
        row.eachCell((c, i) => { const t = norm(val(c)).toLowerCase(); if (t === 'price per lb') cols.p = i; if (t === 'tl weight') cols.w = i; if (/^prefer+ed price$/.test(t)) cols.f = i; });
        return;
      }
      if (!cur) return;
      if (!a) { if (![2, 3, 4, 5].some(i => val(row.getCell(i)) != null)) cur = null; return; }
      if (a === 'Nominal Size') return;
      secs[cur].push({ name: a, w: num(val(row.getCell(cols.w))), lb: num(val(row.getCell(cols.p))), f: num(val(row.getCell(cols.f))), q: num(val(row.getCell(2))) || 0 });   // q = pieces available (blank → 0 = not in stock)
    });
    const pick = (sec, n, grp) => {
      if (!secs[sec]) throw new Error('Section "' + sec + '" not found in the price list');
      const out = [];
      secs[sec].forEach(x => {
        if (!(x.lb > 0) || !(x.w > 0)) return;
        const d = dims(x.name, n); if (!d) return;
        const o = { name: x.name };
        if (grp) o.grp = grp;
        const lb6 = Math.round(x.lb * 1e6) / 1e6; o.lb = lb6;
        if (n === 2) o.L = d[1];
        o.kg = r9(lb6 / 0.45359237); o.w = x.w; o.d = d; o.q = x.q;
        out.push(o);
      });
      if (!out.length) throw new Error('Section "' + sec + '": no priced items');
      return out;
    };
    /* Flux Tubes (section "FLUX Tubes"): name like '2" OD 1/2" ID x 72" LoOx'; "Price Per lb" is blank there, so $/lb = Prefered Price (per piece) ÷ TL Weight (lb per piece). They join the Rods list (group "Flux Tubes"). */
    const fnum = t => { t = String(t).trim(); const m = /^(?:(\d+)\s+)?(\d+)\/(\d+)$/.exec(t); return m ? Number(m[1] || 0) + Number(m[2]) / Number(m[3]) : Number(t); };
    const flux = [];
    const fkey = Object.keys(secs).find(k => /^flux\s*tubes?$/i.test(k));
    if (fkey) secs[fkey].forEach(x => {
      const NF_ = '(\\d+(?:\\.\\d+)?|\\d+\\/\\d+)', Q_ = '\\s*(?:"|\u201d)?\\s*', SEP_ = '\\s*[xX\u00d7]\\s*';
      /* two spellings: '2" OD 1/2" ID x 72" LoOx' (Oct26 list) and 'FL 2X1/2X72 LoOx' (OD X ID X length, Dec list) */
      const m = new RegExp('^\\s*' + NF_ + Q_ + 'OD\\s+' + NF_ + Q_ + 'ID' + SEP_ + '(\\d+(?:\\.\\d+)?)', 'i').exec(x.name) || new RegExp('^\\s*FL\\s+' + NF_ + SEP_ + NF_ + SEP_ + '(\\d+(?:\\.\\d+)?)', 'i').exec(x.name);
      const lbp = x.lb > 0 ? x.lb : (x.f > 0 && x.w > 0 ? x.f / x.w : 0);
      if (!m || !(lbp > 0) || !(x.w > 0)) return;
      const lb6 = Math.round(lbp * 1e6) / 1e6, od = fnum(m[1]), id = fnum(m[2]), L = Number(m[3]);
      flux.push({ name: x.name, grp: 'Flux Tubes', lb: lb6, L, kg: r9(lb6 / 0.45359237), w: x.w, d: [od, L], id, q: x.q });
    });
    /* ISO Rounds (section "ISO Rounds"): 'ISO 7.5X7.6 PFI-20', 'ISO 7" x 11" ISO-63', 'ISO 28.5\u201d x 30.5\u201d PFI-35' = OD x length. Only the rows with a weight (TL Weight) and a price ($/lb, or Prefered Price per piece \u00f7 weight) and numeric sizes ('5xV' and '9-11' are left out). They join BOTH the Rods and the Rounds lists (group "ISO Rounds"). */
    const isoR = [];
    const ikey = Object.keys(secs).find(k => /^iso\s*rounds?$/i.test(k));
    if (ikey) secs[ikey].forEach(x => {
      const m = /^\s*(?:ISO\s+)?(\d+(?:\.\d+)?)\s*["\u201d\u201c]?\s*[xX\u00d7]\s*(\d+(?:\.\d+)?)\s*["\u201d\u201c]?(?:\s+\S.*)?$/i.exec(x.name);
      const lbp = x.lb > 0 ? x.lb : (x.f > 0 && x.w > 0 ? x.f / x.w : 0);
      if (!m || !(lbp > 0) || !(x.w > 0)) return;
      const lb6 = Math.round(lbp * 1e6) / 1e6, od = Number(m[1]), L = Number(m[2]);
      isoR.push({ name: x.name.replace(/[\u201c\u201d]/g, '"'), grp: 'ISO Rounds', lb: lb6, L, kg: r9(lb6 / 0.45359237), w: x.w, d: [od, L], q: x.q });
    });
    const blocks = [];
    [['Blocks', 'PFR blocks'], ['PF Blocks', 'PF Blocks'], ['SEC', 'SEC'], ['PFR-N Blocks', 'PFR-N Blocks'], ['ISO Blocks', 'ISO Blocks']]
      .forEach(([s, g]) => { if (secs[s]) blocks.push(...pick(s, 3, g)); });
    if (!blocks.length) throw new Error('No block prices found');
    return { prices_blocks: blocks, prices_rods: pick('Extruded rods', 2).concat(flux, isoR), prices_rounds: pick('PDF-N Molded Rounds', 2).concat(isoR) };
  }

  /* ---------- Parma M Aged Report (sheet "Data") ---------- */
  function frac(s) { const p = s.trim().split(/\s+/); if (p.length === 2) { const [a, b] = p[1].split('/'); return Number(p[0]) + Number(a) / Number(b); } return Number(s); }
  function parma(wb, srcName) {
    const ws = sheet(wb, 'Data');
    const head = {}; ws.getRow(1).eachCell((c, i) => { head[norm(val(c)).toLowerCase()] = i; });
    const need = ['description', 'lot #', 'warehouse', 'location', 'qty on hand', 'unit cost'];   // only warehouse AGM12300 is used
    need.forEach(k => { if (!head[k]) throw new Error('Parma "Data" sheet: column "' + k + '" not found'); });
    const N = '(\\d+(?:\\.\\d+)?(?:\\s+\\d+/\\d+)?)', X = '\\s*x\\s*';
    const reBL = new RegExp('^' + N + X + N + X + N, 'i'), re2 = new RegExp('^' + N + X + N, 'i'), reCL = new RegExp('^' + N + X + N + '\\s*,\\s*' + N + X + N, 'i');
    const rows = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      if (norm(val(ws.getCell(r, head['warehouse']))).toUpperCase() !== 'AGM12300') continue;
      const desc = norm(val(ws.getCell(r, head['description'])));
      if (!/nominal|offall|scrap|remnant/i.test(desc)) continue;   // SCRAP and REMNANT are listed together with Offall
      const qty = num(val(ws.getCell(r, head['qty on hand'])));
      if (!(qty > 0)) continue;
      const lot = norm(val(ws.getCell(r, head['lot #'])));
      const lotD = lot.replace(/[\u2013\u2014]/g, '-');
      /* Flux Tubes: lot "... FL - TB - OD x ID x length - FLUX ..." (Nominal and Offall) -> category FL, dimensions [OD, length, ID] (the Rods tab uses OD and length) */
      const fl = /flux/i.test(desc) ? new RegExp('(?:^|[\\s-])FL\\s*-\\s*(?:TB\\s*-\\s*)?' + N + X + N + X + N, 'i').exec(lotD) : null;
      const m = fl ? ['', 'FL', ''] : /(?:^|[\s-])(BL|RD|RN|CL|EL)\s*-?\s*(?=[\d(])(.*)$/.exec(lotD);
      if (!m) continue;
      const cat = m[1], rest = m[2]; let d = null, mm;
      if (cat === 'FL') d = [frac(fl[1]), frac(fl[3]), frac(fl[2])];
      else if (cat === 'BL') { mm = reBL.exec(rest); d = mm && mm.slice(1).map(frac); }
      else if (cat === 'CL') { mm = reCL.exec(rest); d = mm && mm.slice(1).map(frac); if (d && d[0] > d[2]) d = [d[2], d[3], d[0], d[1]]; }
      else if (cat === 'EL') {   /* Electrodes: OD x length. When the lot also has a size in parentheses ("Usable" or not), that one is the size used */
        mm = new RegExp('\\([^)]*?' + N + X + N, 'i').exec(rest) || re2.exec(rest) || new RegExp('^' + N + '\\s*-\\s*' + N + '(?=\\s*-\\s*EL\\b)', 'i').exec(rest);   // "EL-12-36-EL-254" = 12 x 36
        d = mm && mm.slice(1).map(frac); }
      else { mm = re2.exec(rest); if (mm && /^\s*x\s*\d/i.test(rest.slice(mm[0].length))) mm = null; d = mm && mm.slice(1).map(frac); }
      if (!d || d.some(x => !isFinite(x))) continue;
      const cost = num(val(ws.getCell(r, head['unit cost']))); if (cost == null) continue;
      const ag = head['aging period'] ? norm(val(ws.getCell(r, head['aging period']))).toLowerCase() : '';   // 1 Under 1 Year, 2 Over 1 Year, 3 Over 2 Years, 4 Over 3 Years, 0 unknown
      const age = /under\s*1/.test(ag) ? 1 : /over\s*3/.test(ag) ? 4 : /over\s*2/.test(ag) ? 3 : /over\s*1/.test(ag) ? 2 : 0;
      /* Electrodes: every line is ONE piece (Qty On Hand is its weight in lb, Unit Cost is $/lb): the piece cost is Qty x Unit Cost */
      const isEL = cat === 'EL';
      rows.push([/offall|scrap|remnant/i.test(desc) ? 1 : 0, cat, d, lot, cat === 'FL' ? 'Flux Tubes' : desc.replace(/\s*(NOMINAL STOCK|OFFALL|SCRAP|REMNANT)\s*$/i, '').trim(), isEL ? 1 : qty, norm(val(ws.getCell(r, head['location']))), isEL ? Math.round(qty * cost * 100) / 100 : cost, age].concat(/remnant/i.test(desc) ? [1] : []));   // 10th field 1 = REMNANT (listed with the Offall only when the Digger's "+ remnant" box is ticked)
    }
    if (!rows.length) throw new Error('No usable stock rows found in the Parma "Data" sheet');
    return { source: srcName || 'Parma M Aged Report', rows };
  }

  root.Ei6Import = {
    /* kind: 'devaluation' | 'prices' | 'parma'  ->  { dataset_key: data, ... } */
    parse(kind, wb, srcName) {
      if (kind === 'devaluation') return { devaluation: devaluation(wb, srcName) };
      if (kind === 'prices') return prices(wb);
      if (kind === 'parma') return { parma_stock: parma(wb, srcName) };
      throw new Error('Unknown file kind');
    },
  };
  if (typeof module !== 'undefined') module.exports = root.Ei6Import;
})(typeof window !== 'undefined' ? window : globalThis);
