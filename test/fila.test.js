import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hoje, fila, elegivel, acompanhar } from '../lib/cliente.js'

test('meia-noite em Fortaleza', () => {
  assert.equal(hoje(new Date('2026-12-29T02:59:59Z')), '2026-12-28')
  assert.equal(hoje(new Date('2026-12-29T03:00:00Z')), '2026-12-29')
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

test('acompanhamento permanece ativo enquanto a Muza não responde', async (t) => {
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
test('seleção para conferência manual exclui foto completa, legado e leitura em andamento', () => {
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

test('sem serviço configurado a fila só salva as fotos', async () => {
  const chamadas = []
  const uploads = fila(async (rota) => {
    chamadas.push(rota)
    return { muza: false }
  })
  for (const id of [1, 2]) {
    let estado
    await uploads.enviar(id, 'jpeg', (r) => { estado = r })
    assert.equal(estado.status, 'pendente')
    assert.equal(estado.salva, true)
  }
  assert.deepEqual(chamadas, ['fotos', 'fotos'])
})
