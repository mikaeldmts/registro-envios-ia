import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hoje, fila, elegivel, acompanhar } from '../lib/cliente.js'

test('meia-noite em Fortaleza', () => {
  assert.equal(hoje(new Date('2026-12-29T02:59:59Z')), '2026-12-28')
  assert.equal(hoje(new Date('2026-12-29T03:00:00Z')), '2026-12-29')
})

test('fila continua uploads durante leitura e pausa IA após 429', async () => {
  const espera = Promise.withResolvers()
  const chamadas = [],
    estados = {}
  const f = fila(async (rota, { id }) => {
    chamadas.push(rota + id)
    if (rota === 'ler') {
      await espera.promise
      throw Object.assign(Error('limite'), { code: 429, corpo: { status: 'pendente' } })
    }
  })
  await Promise.all([1, 2, 3].map((i) => f.enviar(i, 'jpeg', (v) => (estados[i] = v))))
  assert.deepEqual(chamadas, ['fotos1', 'ler1', 'fotos2', 'fotos3'])
  espera.resolve()
  await f.ler(4, () => {})
  assert.equal(chamadas.length, 4)
  assert.deepEqual(
    Object.values(estados).map((i) => i.status),
    ['pendente', 'pendente', 'pendente']
  )
})

test('seleção do recheck exclui foto completa, legado e leitura em andamento', () => {
  const base = { foto_id: 'a', envio_id: 1, pedido: '1', nf: '2', status: 'registrado' }
  const itens = [
    base,
    { ...base, nf: null },
    { ...base, cliente: null },
    { ...base, volume: null },
    { foto_id: 'b', status: 'erro' },
    { foto_id: 'c', status: 'pendente' },
    { foto_id: 'd', status: 'processando' },
    {}
  ]
  assert.deepEqual(
    itens.filter(elegivel).map((i) => i.foto_id),
    ['a', 'a', 'a', 'b', 'c']
  )
})

test('sem acesso à Groq, a fila mantém os próximos uploads e pausa somente as leituras', async () => {
  const chamadas = []
  const f = fila(async (rota) => {
    chamadas.push(rota)
    if (rota === 'ler') throw Object.assign(Error('sem acesso'), { code: 503, corpo: { status: 'pendente' } })
  })
  const estados = {}
  for (const id of [1, 2]) await f.enviar(id, 'jpeg', (estado) => (estados[id] = estado.status))
  await f.ler(3, () => {})
  assert.deepEqual(chamadas, ['fotos', 'ler', 'fotos'])
  assert.deepEqual(Object.values(estados), ['pendente', 'pendente'])
})

test('reservas da Muza não bloqueiam o próximo upload ou a leitura de outra foto', async () => {
  const espera = Promise.withResolvers()
  const chamadas = []
  const estados = {}
  const f = fila(async (rota, { id, acompanhar }) => {
    chamadas.push(rota + id)
    if (rota === 'fotos') return { muza: true }
    assert.equal(acompanhar, true)
    if (id === 1) await espera.promise
    return { status: 'registrado' }
  })
  for (const id of [1, 2])
    await f.enviar(id, 'jpeg', (patch) => {
      estados[id] = patch.status
    })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(chamadas, ['fotos1', 'ler1', 'fotos2', 'ler2'])
  assert.equal(estados[1], 'pendente')
  assert.equal(estados[2], 'registrado')
  espera.resolve()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(estados[1], 'registrado')
})

test('acompanhamento permanece ativo após a janela inicial e duas reservas longas', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  let consultas = 0
  const resultado = acompanhar('foto', async () => {
    consultas++
    return consultas < 4 ? { aguardando: true } : { status: 'registrado' }
  })
  for (const segundos of [120, 183, 180]) {
    await new Promise((resolve) => setImmediate(resolve))
    t.mock.timers.tick(segundos * 1000)
  }
  assert.equal((await resultado).status, 'registrado')
  assert.equal(consultas, 4)
})
