import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { tsImport } from 'tsx/esm/api'
import {
  dataFolha,
  emissaoFolha,
  horarioFolha,
  marcaStatus,
  secoesImpressao,
  totalRegistros
} from '../lib/impressao.js'

const css = readFileSync(new URL('../pages/style.css', import.meta.url), 'utf8')

test('data e emissão usam o calendário de Fortaleza, sem deslocar o dia', () => {
  assert.equal(dataFolha('2026-12-30'), '30/12/2026')
  assert.equal(dataFolha(''), '')
  assert.equal(horarioFolha('2026-12-30T15:00:00Z'), '12:00')
  assert.equal(horarioFolha(''), '')
  const virada = new Date('2026-12-31T01:30:00Z')
  assert.match(emissaoFolha(virada), /30\/12\/2026/)
  assert.match(emissaoFolha(virada), /22:30/)
})

test('só pendente e revisão levam marca; concluído não parece incompleto', () => {
  assert.equal(marcaStatus('registrado'), '')
  assert.equal(marcaStatus('revisao'), 'Revisão')
  assert.equal(marcaStatus('erro'), 'Revisão')
  assert.equal(marcaStatus('pendente'), 'Pendente')
  assert.equal(marcaStatus('processando'), 'Pendente')
  assert.equal(marcaStatus(undefined), 'Pendente')
  assert.equal(totalRegistros(1), '1 registro')
  assert.equal(totalRegistros(2), '2 registros')
})

test('Todas separa NB, Divine e sem perfil; filtro único não mistura a folha', () => {
  const linhas = [
    { perfil: 'divine', pedido: 'd1', cliente: 'Divine' },
    { perfil: 'nb', pedido: 'n1', cliente: 'NB um' },
    { perfil: null, pedido: 's1', cliente: 'Antigo' },
    { perfil: 'nb', pedido: 'n2', cliente: 'NB dois' },
    { perfil: '', pedido: 's2', cliente: 'Antigo dois' }
  ]
  const todas = secoesImpressao(linhas, '')
  assert.deepEqual(
    todas.map((s) => [s.titulo, s.linhas.map((l) => l.pedido)]),
    [
      ['NB (J&T)', ['n1', 'n2']],
      ['Divine Pro', ['d1']],
      ['Sem perfil', ['s1', 's2']]
    ]
  )
  const soDivine = secoesImpressao(
    linhas.filter((l) => l.perfil !== 'nb'),
    ''
  )
  assert.deepEqual(
    soDivine.map((s) => s.titulo),
    ['Divine Pro', 'Sem perfil']
  )
  const nb = secoesImpressao(linhas, 'nb')
  assert.equal(nb.length, 1)
  assert.equal(nb[0].titulo, 'NB (J&T)')
  assert.equal(nb[0].linhas.length, linhas.length)
  assert.deepEqual(secoesImpressao([], ''), [{ chave: 'todas', titulo: 'Todas as operações', linhas: [] }])
  assert.equal(secoesImpressao([], 'divine')[0].titulo, 'Divine Pro')
})

test('o CSS de impressão esconde a tela, repete o cabeçalho e pede A4 paisagem', () => {
  assert.match(css, /\.impressao \{ display:\s*none/)
  assert.match(css, /size:\s*A4 landscape/)
  assert.match(css, /table-header-group/)
  assert.match(css, /table-footer-group/)
  assert.match(css, /page-break-inside:\s*avoid/)
  assert.match(css, /break-inside:\s*avoid/)
  assert.match(css, /page-break-before:\s*always/)
  assert.match(css, /counter\(page\)/)
  assert.match(css, /main > \*:not\(\.impressao\).*dialog.*img/s)
  assert.match(css, /\.impressao \.quebra \{ break-before:\s*page/)
})

async function montar(t) {
  const { default: Impressao } = await tsImport('../componentes/Impressao.jsx', import.meta.url)
  const { default: Dia } = await tsImport('../componentes/Dia.jsx', import.meta.url)
  const { window } = new JSDOM('<main></main>')
  const { document } = window
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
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
  return { root, document, window, Impressao, Dia }
}

test('a folha impressa usa a lista do clique e separa as operações', async (t) => {
  const { root, document, Impressao } = await montar(t)
  const quando = new Date('2026-12-30T18:05:00Z')
  const linhas = [
    {
      foto_id: 'nb-1',
      perfil: 'nb',
      status: 'registrado',
      pedido: '100',
      nf: '900',
      cliente: 'Cliente NB',
      volume: '1/1',
      transportadora: 'J&T Express',
      autor: 'muza',
      hora: '2026-12-30T15:00:00Z'
    },
    {
      foto_id: 'dv-1',
      perfil: 'divine',
      status: 'revisao',
      pedido: '200',
      nf: '',
      cliente: 'Cliente Divine',
      volume: '2/2',
      transportadora: 'Total Express',
      colaborador: 'ana',
      hora: '2026-12-30T16:00:00Z'
    },
    {
      id: 'antigo',
      perfil: null,
      status: 'pendente',
      pedido: '',
      cliente: 'Cliente Antigo',
      transportadora: 'Outra',
      autor: 'legado'
    }
  ]
  await act(() =>
    root.render(React.createElement(Impressao, { copia: { linhas, data: '2026-12-30', filtro: '', quando } }))
  )
  const secoes = [...document.querySelectorAll('.impressao section')]
  assert.deepEqual(
    secoes.map((s) => s.dataset.operacao),
    ['nb', 'divine', 'sem-perfil']
  )
  assert.equal(secoes[0].className, '')
  assert.equal(secoes[1].className, 'quebra')
  assert.equal(secoes[2].className, 'quebra')
  assert.match(secoes[0].textContent, /NB \(J&T\)/)
  assert.match(secoes[0].textContent, /30\/12\/2026/)
  assert.match(secoes[0].textContent, /1 registro/)
  assert.match(secoes[0].textContent, /Emitido em/)
  assert.match(secoes[0].textContent, /15:05/)
  assert.match(secoes[1].textContent, /Divine Pro/)
  assert.match(secoes[1].textContent, /1 registro/)
  assert.match(secoes[2].textContent, /Sem perfil/)
  assert.match(secoes[2].textContent, /1 registro/)
  assert.doesNotMatch(secoes[0].textContent, /Cliente Divine|Cliente Antigo/)
  assert.doesNotMatch(secoes[1].textContent, /Cliente NB|Cliente Antigo/)
  assert.deepEqual(
    [...secoes[0].querySelectorAll('thead th')].map((n) => n.textContent).slice(1),
    ['PEDIDO', 'NF', 'CLIENTE', 'VOLUME', 'TRANSPORTADORA', 'USUÁRIO']
  )
  const linhaNb = secoes[0].querySelector('tbody tr')
  assert.equal(linhaNb.className, 'concluido')
  assert.equal(linhaNb.querySelector('.marca'), null)
  assert.match(linhaNb.textContent, /100/)
  assert.match(linhaNb.textContent, /muza/)
  assert.match(linhaNb.textContent, /12:00/)
  const linhaDv = secoes[1].querySelector('tbody tr')
  assert.equal(linhaDv.querySelector('.marca').textContent, 'Revisão')
  assert.match(linhaDv.textContent, /—/)
  assert.equal(secoes[2].querySelector('.marca').textContent, 'Pendente')
  assert.equal(document.querySelector('.impressao img'), null)
  assert.equal(document.querySelector('.impressao dialog'), null)
  assert.doesNotMatch(document.querySelector('.impressao').textContent, /\/api\/fotos/)
})

test('o botão Imprimir folha congela a tabela exibida e ignora a atualização seguinte', async (t) => {
  const { root, document, window, Dia } = await montar(t)
  const iniciais = [
    {
      foto_id: 'a',
      perfil: 'nb',
      status: 'registrado',
      pedido: '111',
      cliente: 'Antes',
      transportadora: 'J&T Express',
      autor: 'muza',
      hora: '2026-12-30T15:00:00Z'
    },
    {
      foto_id: 'b',
      perfil: 'divine',
      status: 'pendente',
      pedido: '222',
      cliente: 'Também antes',
      transportadora: 'Total Express',
      autor: 'bia',
      hora: '2026-12-30T16:00:00Z'
    }
  ]
  const novas = [
    {
      foto_id: 'c',
      perfil: 'nb',
      status: 'registrado',
      pedido: '999',
      cliente: 'Depois',
      transportadora: 'J&T Express',
      autor: 'nova',
      hora: '2026-12-30T17:00:00Z'
    }
  ]
  let fase = 'inicial'
  const impressoes = []
  window.print = () => impressoes.push(document.querySelector('.impressao')?.textContent || '')
  t.mock.method(globalThis, 'fetch', async () => Response.json(fase === 'inicial' ? iniciais : novas))
  await act(async () => {
    root.render(React.createElement(Dia, { admin: true, podeExcluir: false, bloquear() {}, operacao: '' }))
  })
  for (let i = 0; i < 20 && !document.body.textContent.includes('Antes'); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10))
    })
  }
  assert.match(document.body.textContent, /Imprimir folha/)
  assert.match(document.body.textContent, /Antes/)
  fase = 'novas'
  await act(async () => document.querySelector('button.imprimir').click())
  assert.equal(impressoes.length, 1)
  assert.match(impressoes[0], /Antes/)
  assert.match(impressoes[0], /Também antes/)
  assert.match(impressoes[0], /NB \(J&T\)/)
  assert.match(impressoes[0], /Divine Pro/)
  assert.doesNotMatch(impressoes[0], /Depois/)
  const congelada = document.querySelector('.impressao').textContent
  await act(async () => document.querySelector('[aria-label=Atualizar]').click())
  for (let i = 0; i < 20 && !document.querySelector('.folha')?.textContent.includes('Depois'); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10))
    })
  }
  assert.match(document.querySelector('.folha').textContent, /Depois/)
  assert.doesNotMatch(document.querySelector('.folha').textContent, /Antes/)
  assert.equal(document.querySelector('.impressao').textContent, congelada)
  assert.equal(impressoes.length, 1)
  assert.equal(document.querySelector('.impressao img'), null)
})
