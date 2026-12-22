const { Redis } = require("@upstash/redis");
const kv = new Redis({ url: process.env.UPSTASH_REDIS_REST_KV_REST_API_URL, token: process.env.UPSTASH_REDIS_REST_KV_REST_API_TOKEN });

// === GUARDAR EN TU GOOGLE SHEET VIEJO ===
async function logToSheet({date, name, from, text, dir, fileName, post_url, post_title}){
  const url = process.env.GOOGLE_SHEET_URL;
  if(!url) return;
  try{ await fetch(url, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({date, name, from, text, dir, fileName, post_url, post_title}) }); }catch(e){ console.log('Sheet log fail', e); }
}

// === MANDAR WHATSAPP ===
async function sendWhatsApp(to, body){
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID || process.env.PHONE_NUMBER_ID;
  return fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body } }) });
}
// ===
// === BOT - SOLO SE VENDE MÓDULO III POR AHORA ===
const MODULO_II_REPLY = `¡Muchas gracias por tu interés en el curso! 🏛️
En el siguiente enlace podrás revisar el brochure completo con el temario, fechas, precios y detalles de inscripción:
🔗 https://drive.google.com/file/d/1buH0uX3jriaakXX2EUMZVpW-KkD4sKvE/view?usp=sharing
Si tienes alguna consulta adicional o deseas confirmar tu vacante, quedo atento para ayudarte. 🤝`;

const MODULO_I_REPLY = `¡Muchas gracias por tu interés en el curso! 🏛️
En el siguiente enlace podrás revisar el brochure completo del Módulo I:
🔗 https://csicaribe.com/pages/dinamicaestructural2026
Si tienes alguna consulta adicional o deseas confirmar tu vacante, quedo atento para ayudarte. 🤝`;

const GENERIC_REPLY = `¡Muchas gracias por tu interés! 🏛️
¿Me confirma en qué curso está interesado? Así le comparto el brochure correcto con temario, fechas y precios.

Escriba el número:
1 - Dinámica Estructural Completo
2 - Dinámica Estructural Módulo III
3 - Indicanos el Curso de su Interés

Quedo atento para ayudarle. 🤝`;

function normalizar(t){
  return (t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\w\s]/g,' ').trim();
}

function getReplyByReferral(post_url, post_title, text){
  const title = normalizar(post_title);
  const msg = normalizar(text);
  const hasReferral = !!(post_url && post_url.trim() !== '');

  // ⭐ NUEVO 0. NO RESPONDER - gracias, ok, listo, etc.
  // Si solo dice eso, no mandamos NADA. Si además pide info, sí le mandamos menú abajo.
  const NO_RESPONDER = ['gracias','ok','listo','entendido','perfecto','de acuerdo','genial','bien','vale'];
  const PEDIR_INFO = ['info','brochure','curso','precio','temario','quiero','modulo','inscribir','inscribirme','costo','cuanto','horario','fecha','inicio','cupo','vacante','dinamica','estructural','grados'];
  const pideInfo = PEDIR_INFO.some(p => msg.includes(p));
  const soloAgradecimiento = NO_RESPONDER.some(p => msg.includes(p)) && !pideInfo;
  if (soloAgradecimiento) return null;

  // 1. Si ya le mandamos el menú y responde 1, 2, 3
  if(msg === '1' || msg.includes('opcion 1')) return MODULO_I_REPLY;
  if(msg === '2' || msg.includes('opcion 2')) return MODULO_II_REPLY;
  if(msg === '3' || msg.includes('opcion 3')) return `¡Perfecto! ¿Me detalla el curso de su interés? Así le comparto la información correcta. 🤝`;

  // 2. Si escribe Módulo I explícito
  if(title.includes('modulo i') || msg.includes('modulo i')) return MODULO_I_REPLY;

  // 3. SI VIENE DE REFERRAL (de CUALQUIER anuncio) -> ES MÓDULO II DIRECTO
  if(hasReferral) return MODULO_II_REPLY;

  // 4. SI PREGUNTA POR DINÁMICA ESTRUCTURAL -> ES MÓDULO II DIRECTO
  if(msg.includes('dinamica') || msg.includes('estructural') || msg.includes('modulo ii') || msg.includes('modulo 2') || msg.includes('n grados') || msg.includes('grados de libertad')) return MODULO_II_REPLY;
  if(title.includes('dinamica') || title.includes('modulo ii') || title.includes('n grados')) return MODULO_II_REPLY;

  // 5. ⭐ SOLO SI PIDE INFO -> MENÚ DE 3 OPCIONES
  // Ya NO entra por "hola", "buenas", ni por mensajes cortos
  if(pideInfo) return GENERIC_REPLY;

  // 6. Si no es nada de eso, no responde automático, lo respondes tú
  return null;
}
// ===
// Descargar foto/video/documento de Meta y convertirlo a base64 para guardarlo en el panel
async function downloadMedia(mediaId) {
  const token = process.env.WHATSAPP_TOKEN;
  const r1 = await fetch(`https://graph.facebook.com/v21.0/${mediaId}`, { headers: { Authorization: `Bearer ${token}` } });
  const j1 = await r1.json();
  if (!j1.url) return null;
  const r2 = await fetch(j1.url, { headers: { Authorization: `Bearer ${token}` } });
  const buf = Buffer.from(await r2.arrayBuffer());
  const mime = j1.mime_type || 'image/jpeg';
  if (buf.length > 4 * 1024 * 1024) return { tooBig: true, mime, url: j1.url };
  return { dataUrl: `data:${mime};base64,${buf.toString('base64')}`, mime, fileName: j1.filename || 'archivo' };
}

module.exports = async function handler(req, res) {
  if (req.method === 'GET') {
    const mode = req.query['hub.mode']; const token = req.query['hub.verify_token']; const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && token === process.env.WHATSAPP_VERIFY_TOKEN) return res.status(200).send(challenge);
    return res.status(403).send('Forbidden');
  }
  if (req.method === 'POST') {
    try {
      const entry = req.body.entry?.[0]; const change = entry?.changes?.[0]; const value = change?.value;
      const msgs = value?.messages || []; const contacts = value?.contacts || [];
      const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID || process.env.PHONE_NUMBER_ID;
      const MY_PHONE = process.env.MY_PHONE || '';

      for (const m of msgs) {
        const phone = m.from;
        const name = contacts.find(c => c.wa_id === phone)?.profile?.name || phone;

        let text = '';
        let file = ''; let fileName = ''; let fileType = '';
        if (m.type === 'text') text = m.text?.body || '';
        else if (m.type === 'image') { text = m.image?.caption || '📷 Foto'; const d = m.image?.id ? await downloadMedia(m.image.id) : null; if (d?.dataUrl) { file = d.dataUrl; fileName = 'foto.jpg'; fileType = d.mime; } else if (d?.tooBig) text = '📷 Foto muy grande (más de 4MB) - pídele que la mande más pequeña'; }
        else if (m.type === 'video') { text = m.video?.caption || '🎥 Video'; const d = m.video?.id ? await downloadMedia(m.video.id) : null; if (d?.dataUrl) { file = d.dataUrl; fileName = 'video.mp4'; fileType = d.mime; } }
        else if (m.type === 'document') { text = m.document?.caption || `📄 ${m.document?.filename || 'Documento'}`; const d = m.document?.id ? await downloadMedia(m.document.id) : null; if (d?.dataUrl) { file = d.dataUrl; fileName = m.document.filename || 'documento'; fileType = d.mime; } }
        else if (m.type === 'audio') { text = '🎤 Audio'; const d = m.audio?.id ? await downloadMedia(m.audio.id) : null; if (d?.dataUrl) { file = d.dataUrl; fileName = 'audio.ogg'; fileType = d.mime; } }
        else if (m.type === 'sticker') { text = '😀 Sticker'; }
        else text = m.text?.body || `[${m.type || 'mensaje'}]`;

        if (!text) text = '[mensaje sin texto]';

        const referral = m.referral || m.context?.referral || null;
        const post_url = referral?.source_url || referral?.source_id || '';
        const post_title = referral?.headline || referral?.body || '';

        await kv.rpush(`chat:${phone}`, JSON.stringify({ from: phone, name, text, dir: 'in', time: Date.now(), post_url: post_url || '', post_title: post_title || '', file, fileName, fileType }));
        await kv.zadd('chats', { score: Date.now(), member: phone });
        const existing = await kv.hgetall(`contact:${phone}`) || {};
        await kv.hset(`contact:${phone}`, { phone, name: name || existing.name || phone, lastMessage: text, lastTime: String(Date.now()), post_url: post_url || existing.post_url || '', post_title: post_title || existing.post_title || '' });

        await logToSheet({ date: new Date().toLocaleString('es-PE'), name, from: phone, text, dir: 'in', fileName, post_url: post_url||'', post_title: post_title||'' });

        // === RESPUESTA AUTOMÁTICA ===
        const autoReply = getReplyByReferral(post_url, post_title, text);
        if(autoReply){
          await kv.rpush(`chat:${phone}`, JSON.stringify({ from: phone, name: 'CSI CARIBE+ (Bot)', text: autoReply, dir: 'out', time: Date.now(), post_url: '', post_title: '', file: '', fileName: '', fileType: '' }));
          await sendWhatsApp(phone, autoReply).catch(e => console.log('No se pudo mandar auto-reply', e));
          await logToSheet({ date: new Date().toLocaleString('es-PE'), name: 'CSI CARIBE+ (Bot)', from: phone, text: autoReply, dir: 'out', fileName: '', post_url: post_url||'', post_title: post_title||'' });
        }

        if (MY_PHONE && phone !== MY_PHONE) {
          const notif = `🔔 Nuevo mensaje en CSI CARIBE+\n\nDe: ${name} (${phone})\nMensaje: ${text}` + (file ? `\n📎 Trae archivo adjunto, míralo en el panel` : '') + (post_url ? `\nPost: ${post_url}` : '');
          await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to: MY_PHONE, type: 'text', text: { body: notif } }) }).catch(e => console.log('No se pudo notificar', e));
        }
      }
      return res.json({ ok: true });
    } catch (e) { console.error(e); return res.json({ ok: true }); }
  }
};
