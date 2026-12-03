const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 8080, DT = 1 / 30, R = 34;
const EL = { fire:{d:11,s:26,cd:.38,v:1}, water:{d:11,s:30,cd:.4,v:1}, earth:{d:16,s:18,cd:.6,v:.9}, air:{d:7,s:38,cd:.24,v:1.1} };
const rooms = new Map(), num = (x, m) => Number.isFinite(x) ? Math.max(-m, Math.min(m, x)) : 0;
const tx = (w, m) => w.readyState === 1 && w.send(JSON.stringify(m));
const bc = (r, m) => r.ps.forEach(p => tx(p.ws, m));
const mkCode = () => { let c; do c = Array.from({length:4}, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random()*24|0]).join(''); while (rooms.has(c)); return c; };
let nid = 1;

function lobby(r) { bc(r, { t:'l', n:r.ps.size, host:r.host, room:r.code }); }
function startRound(r) {
  r.run = true; r.over = 0; r.pj = []; const mi = Math.random()*8|0; let i = 0;
  r.ps.forEach(p => { p.team = i%2; const s = p.team ? -1 : 1;
    Object.assign(p, { x:(i>>1)*6-3, z:24*s, hp:100, dead:false, cd:[0,0,0], dash:0, dx:0, dz:0, mx:0, mz:0, aim:s>0?Math.PI:0 }); i++; });
  const list = [...r.ps.values()].map(q => ({ id:q.id, el:q.el, team:q.team, x:q.x, z:q.z }));
  r.ps.forEach(p => tx(p.ws, { t:'start', mi, you:{ id:p.id, team:p.team, el:p.el }, players:list }));
}
function dmg(r, p, d) { p.hp = Math.max(0, p.hp - d); if (!p.hp) p.dead = true; }

setInterval(() => { rooms.forEach(r => {
  if (!r.run) return;
  r.ps.forEach(p => { if (p.dead) return; p.cd = p.cd.map(c => Math.max(0, c - DT));
    let vx, vz;
    if (p.dash > 0) { p.dash -= DT; vx = p.dx*34; vz = p.dz*34; }
    else { const l = Math.hypot(p.mx, p.mz), k = l > 1 ? 1/l : 1, v = 10*EL[p.el].v; vx = p.mx*k*v; vz = p.mz*k*v; }
    p.x += vx*DT; p.z += vz*DT; const d = Math.hypot(p.x, p.z); if (d > R) { p.x *= R/d; p.z *= R/d; } });
  r.pj = r.pj.filter(b => { b.x += b.vx*DT; b.z += b.vz*DT; b.l -= DT; if (b.l <= 0) return false;
    for (const p of r.ps.values()) if (!p.dead && p.team !== b.team && Math.hypot(p.x-b.x, p.z-b.z) < 1.6) { dmg(r, p, b.d); return false; }
    return true; });
  if (++r.k % 2 === 0) bc(r, { t:'s', p:[...r.ps.values()].map(p => [p.id, +p.x.toFixed(2), +p.z.toFixed(2), +p.aim.toFixed(2), p.hp, +p.mx.toFixed(2), +p.mz.toFixed(2)]) });
  if (!r.over) { const alive = new Set([...r.ps.values()].filter(p => !p.dead).map(p => p.team)); if (alive.size <= 1) r.over = 4; }
  else if ((r.over -= DT) <= 0) startRound(r);
}); }, DT * 1000);

const wss = new WebSocketServer({ port: PORT });
wss.on('connection', ws => {
  let r = null, me = null;
  ws.on('message', raw => { let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'j' && !r) {
      const c = String(m.room || '').toUpperCase().slice(0, 4);
      r = c ? rooms.get(c) : null;
      if (c && !r) return tx(ws, { t:'x', msg:'Sala não encontrada' });
      if (r && r.ps.size >= 8) return tx(ws, { t:'x', msg:'Sala cheia' });
      if (!r) { const code = mkCode(); r = { code, ps:new Map(), pj:[], run:false, over:0, k:0, host:null }; rooms.set(code, r); }
      me = { id:nid++, ws, el:EL[m.el] ? m.el : 'fire', team:0, x:0, z:0, hp:100, dead:false, cd:[0,0,0], dash:0, dx:0, dz:0, mx:0, mz:0, aim:0 };
      r.ps.set(me.id, me); if (!r.host) r.host = me.id;
      tx(ws, { t:'j', id:me.id, room:r.code }); lobby(r); return;
    }
    if (!r || !me) return;
    if (m.t === 'go' && r.host === me.id && r.ps.size >= 2 && !r.run) return startRound(r);
    if (!r.run || me.dead) return;
    if (m.t === 'i') { me.mx = num(m.mx, 1); me.mz = num(m.mz, 1); me.aim = num(m.aim, 7); }
    else if (m.t === 'a' && me.cd[0] <= 0) { const E = EL[me.el], s = Math.sin(me.aim), c = Math.cos(me.aim); me.cd[0] = E.cd;
      r.pj.push({ x:me.x+s*1.2, z:me.z+c*1.2, vx:s*E.s*1.25, vz:c*E.s*1.25, l:1.2, d:E.d, team:me.team }); bc(r, { t:'e', k:'a', id:me.id, aim:me.aim }); }
    else if (m.t === 's' && me.cd[1] <= 0) { me.cd[1] = 4.5;
      r.ps.forEach(p => { if (!p.dead && p.team !== me.team && Math.hypot(p.x-me.x, p.z-me.z) < 9) dmg(r, p, 22); }); bc(r, { t:'e', k:'s', id:me.id }); }
    else if (m.t === 'd' && me.cd[2] <= 0) { me.cd[2] = .9; me.dash = .18; const l = Math.hypot(me.mx, me.mz);
      me.dx = l > .1 ? me.mx/l : Math.sin(me.aim); me.dz = l > .1 ? me.mz/l : Math.cos(me.aim); bc(r, { t:'e', k:'d', id:me.id }); }
  });
  ws.on('close', () => { if (!r || !me) return; r.ps.delete(me.id);
    if (!r.ps.size) return rooms.delete(r.code);
    if (r.host === me.id) r.host = r.ps.keys().next().value;
    if (r.ps.size < 2) r.run = false; lobby(r); });
});
console.log('Flowbound server na porta ' + PORT);
