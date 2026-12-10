// Repassa no WhatsApp os avisos de "medição parada" dos painéis de SEO.
// A coleta diária dos painéis (repo agencia-gota-site, paineis/medicao.py) decide o que avisar e publica a fila em
// agenciagota.com.br/planos/medicao-avisos.json. Este script lê a fila junto com o monitor (a cada 5 min) e manda cada
// aviso uma vez só, com os mesmos segredos do CallMeBot. Os ids já enviados ficam em medicao_enviados.json.
// Nunca derruba o monitor: qualquer erro só vai para o log.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

const FILA = process.env.MEDICAO_FILA || 'https://agenciagota.com.br/planos/medicao-avisos.json'
const ARQ = 'medicao_enviados.json'
const DIAS_VALIDOS = 3 // aviso mais velho que isso não é mandado (evita rajada se este arquivo se perder)
const MAX_TENTATIVAS = 5

const enviados = existsSync(ARQ) ? JSON.parse(readFileSync(ARQ, 'utf8')) : { ids: [], tentativas: {} }

async function whatsapp(texto) {
  const phone = process.env.CALLMEBOT_PHONE
  const apikey = process.env.CALLMEBOT_APIKEY
  if (!phone || !apikey) {
    console.log('[sem WhatsApp configurado]', texto)
    return false
  }
  const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(texto)}&apikey=${encodeURIComponent(apikey)}`
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) }).catch((e) => ({ ok: false, status: e.message }))
  console.log('WhatsApp (medição):', res.status)
  return !!res.ok
}

try {
  const res = await fetch(`${FILA}?t=${Date.now()}`, { signal: AbortSignal.timeout(20000), headers: { 'cache-control': 'no-cache' } })
  if (!res.ok) {
    console.log('Fila de medição indisponível:', res.status) // 404 até a primeira rodada publicar a fila
  } else {
    const fila = await res.json()
    const limite = new Date(Date.now() - DIAS_VALIDOS * 86400000).toISOString().slice(0, 10)
    let mudou = false
    for (const a of fila.avisos || []) {
      if (!a.id || enviados.ids.includes(a.id) || (a.criado || '') < limite) continue
      const n = (enviados.tentativas[a.id] || 0) + 1
      if (n > MAX_TENTATIVAS) continue
      const ok = await whatsapp(a.texto)
      if (ok) {
        enviados.ids.push(a.id)
        delete enviados.tentativas[a.id]
      } else {
        enviados.tentativas[a.id] = n
      }
      mudou = true
    }
    if (mudou) {
      enviados.ids = enviados.ids.slice(-200)
      writeFileSync(ARQ, JSON.stringify(enviados, null, 2) + '\n')
    }
    console.log(`Medição: ${(fila.avisos || []).length} avisos na fila, ${enviados.ids.length} já enviados`)
  }
} catch (e) {
  console.log('Medição: fila não lida:', e?.message || e)
}
