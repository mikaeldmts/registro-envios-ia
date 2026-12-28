import { test } from 'node:test'
import assert from 'node:assert/strict'
import { escuro, flashAutomatico, iluminar, suportaLanterna } from '../lib/flash.js'

function cinza(valor) {
  return [valor, valor, valor, 255]
}

test('automático considera a média do quadro e só acende abaixo de 85', () => {
  assert.equal(escuro([...cinza(0), ...cinza(169)]), true)
  assert.equal(escuro([...cinza(0), ...cinza(170)]), false)
  assert.equal(escuro(cinza(255)), false)
})

test('sem suporte a torch, captura normalmente sem aplicar constraints', async () => {
  for (const getCapabilities of [undefined, () => ({}), () => ({ torch: false }), () => { throw Error() }]) {
    const trilha = { getCapabilities, applyConstraints: () => assert.fail() }
    assert.equal(suportaLanterna(trilha), false)
    assert.equal(await flashAutomatico(trilha, {}, () => 'foto'), 'foto')
  }
})

function camera(t, luz) {
  const eventos = []
  const video = {}
  const ctx = {
    drawImage(origem, x, y, largura, altura) {
      eventos.push([origem === video, x, y, largura, altura])
    },
    getImageData: () => ({ data: cinza(luz) })
  }
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) }
  t.after(() => { delete globalThis.document })
  const trilha = {
    getCapabilities: () => ({ torch: true }),
    async applyConstraints({ advanced }) {
      eventos.push(advanced[0].torch)
    }
  }
  return { eventos, video, trilha }
}

test('no claro captura sem acender', async (t) => {
  const { eventos, video, trilha } = camera(t, 180)
  await flashAutomatico(trilha, video, () => eventos.push('foto'))
  assert.deepEqual(eventos, [[true, 0, 0, 32, 32], 'foto'])
})

test('no escuro acende antes da captura e apaga mesmo se a foto falhar', async (t) => {
  const { eventos, video, trilha } = camera(t, 40)
  await assert.rejects(flashAutomatico(trilha, video, () => {
    eventos.push('foto')
    throw Error('imagem inválida')
  }), /imagem inválida/)
  assert.deepEqual(eventos, [[true, 0, 0, 32, 32], true, 'foto', false])
})

test('falha ao ligar ou desligar não impede a foto', async (t) => {
  const { trilha, video } = camera(t, 20)
  trilha.applyConstraints = async () => { throw Error('indisponível') }
  assert.equal(await flashAutomatico(trilha, video, () => 'foto'), 'foto')
})

test('constraint sem resposta tem tempo limite', async () => {
  const trilha = { applyConstraints: () => new Promise(() => {}) }
  assert.equal(await iluminar(trilha, true), false)
})
