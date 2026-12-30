import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { tsImport } from 'tsx/esm/api'

async function montar(t) {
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
  return { root, document, window, Folha }
}

test('clique na linha pendente abre a foto e acompanha a revisão e a conclusão', async (t) => {
  const { root, document, Folha } = await montar(t)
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

test('sem permissão não há seleção nem ação de excluir', async (t) => {
  const { root, document, Folha } = await montar(t)
  const lista = [{ foto_id: crypto.randomUUID(), hora: new Date(), status: 'pendente' }]
  await act(() => root.render(React.createElement(Folha, { lista, podeExcluir: false })))
  assert.equal(document.querySelector('input[type=checkbox]'), null)
  assert.doesNotMatch(document.body.textContent, /Excluir/)
})

test('exclusão individual e múltipla exige confirmação com a quantidade e atualiza sem recarregar', async (t) => {
  const { root, document, window, Folha } = await montar(t)
  const lista = ['pendente', 'registrado', 'revisao'].map((status) => ({
    foto_id: crypto.randomUUID(),
    status,
    hora: new Date()
  }))
  const pedidos = []
  const mensagens = []
  let confirmar = false
  window.confirm = (mensagem) => {
    mensagens.push(mensagem)
    return confirmar
  }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    pedidos.push({ url, ...JSON.parse(options.body) })
    return Response.json({ ok: true })
  })
  function Tabela() {
    const [linhas, atualizar] = React.useState(lista)
    return React.createElement(Folha, {
      lista: linhas,
      podeExcluir: true,
      aoExcluir: (ids) => atualizar(linhas.filter((i) => !ids.has(i.foto_id)))
    })
  }
  await act(() => root.render(React.createElement(Tabela)))
  const clicar = (seletor) => act(async () => document.querySelector(seletor).click())
  await clicar('td .excluir')
  assert.match(mensagens[0], /1 registro/)
  assert.equal(pedidos.length, 0)
  assert.equal(document.querySelectorAll('tbody tr').length, 3)
  await clicar('tr:nth-child(1) input')
  await clicar('tr:nth-child(3) input')
  await clicar('.acoes .excluir')
  assert.match(mensagens[1], /2 registros/)
  assert.equal(pedidos.length, 0)
  confirmar = true
  await clicar('.acoes .excluir')
  assert.deepEqual(pedidos[0], {
    url: '/api/excluir',
    fotos: [lista[0].foto_id, lista[2].foto_id],
    envios: [],
    confirmar: 2
  })
  assert.equal(document.querySelectorAll('tbody tr').length, 1)
  await clicar('td .excluir')
  assert.deepEqual(pedidos[1].fotos, [lista[1].foto_id])
  assert.equal(document.querySelectorAll('tbody tr').length, 0)
  assert.equal(document.querySelector('dialog').open, false)
})

test('impressão usa o dia e a operação da consulta e fica restrita à folha diária com dados', async (t) => {
  const { root, document, window, Folha } = await montar(t)
  const imprimir = t.mock.fn()
  window.print = imprimir
  const lista = [{ id: 1, pedido: '0012', hora: new Date(), status: 'registrado' }]
  const render = (props) => act(() => root.render(React.createElement(Folha, { lista, ...props })))
  const botao = () => document.querySelector('.impressao button')
  await render({})
  assert.equal(botao(), null)
  const dia = { data: '2026-03-02', operacao: 'Divine Pro' }
  await render({ ...dia, lista: [] })
  assert.ok(botao().disabled)
  await render({ ...dia, ocupado: true })
  assert.ok(botao().disabled)
  await render({ ...dia, erroConsulta: 'Sem conexão' })
  assert.ok(botao().disabled)
  await render(dia)
  assert.match(document.querySelector('.papel').textContent, /02\/03\/2026 · Divine Pro · Total de registros: 1/)
  botao().click()
  assert.equal(imprimir.mock.callCount(), 1)
})
