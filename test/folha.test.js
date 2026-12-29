import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { tsImport } from 'tsx/esm/api'

test('clique na linha pendente abre a foto e acompanha a revisão e a conclusão', async (t) => {
  const { default: Folha } = await tsImport('../componentes/Folha.jsx', import.meta.url)
  const { window } = new JSDOM('<main></main>')
  const { document } = window
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true })
  const root = createRoot(document.querySelector('main'))
  t.after(async () => {
    await act(() => root.unmount())
    window.close()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.IS_REACT_ACT_ENVIRONMENT
  })
  const item = { foto_id: crypto.randomUUID(), autor: 'teste', hora: new Date(), perfil: 'nb' }
  const render = (status, campos) =>
    act(() => root.render(React.createElement(Folha, { lista: [{ ...item, status, ...campos }] })))
  await render('pendente')
  assert.deepEqual(
    [...document.querySelectorAll('th')].map((n) => n.textContent),
    ['PEDIDO', 'NF', 'CLIENTE', 'VOLUME', 'TRANSPORTADORA', 'USUÁRIO']
  )
  const linha = document.querySelector('tbody tr')
  assert.match(linha.textContent, /Pendente/)
  await act(() => linha.cells[2].click())
  const modal = document.querySelector('dialog')
  assert.equal(modal.open, true)
  assert.equal(modal.querySelector('img').src, '/api/fotos?id=' + item.foto_id)
  await render('processando')
  assert.match(linha.textContent, /Pendente/)
  await render('revisao', { pedido: '001' })
  assert.match(linha.textContent, /001Revisão/)
  await render('registrado', { cliente: 'Nome Fictício' })
  assert.equal(linha.className, 'registrado')
  assert.match(modal.textContent, /Nome Fictício/)
  assert.equal(modal.open, true)
})
