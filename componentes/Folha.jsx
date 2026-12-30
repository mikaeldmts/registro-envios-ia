import React, { useRef, useState } from 'react'
import { perfis } from '../lib/campos.js'
import { api, elegivel, fuso } from '../lib/cliente.js'

const hora = (data) => new Date(data).toLocaleTimeString('pt-BR', { timeZone: fuso, timeStyle: 'short' })
const chave = (i) => i.foto_id || i.id
const estados = { registrado: 'Concluído', revisao: 'Revisão', erro: 'Revisão' }

export default function Folha({ lista, conferir, ocupado, podeExcluir, aoExcluir, impressao, data }) {
  const modal = useRef(null)
  const [aberta, abrir] = useState(null)
  const [zoom, ampliar] = useState(false)
  const [marcadas, marcar] = useState(new Set())
  const [excluindo, aguardar] = useState(false)
  const [erro, avisar] = useState('')
  const selecionadas = lista.filter((i) => marcadas.has(chave(i)))
  function alternar(i) {
    const novas = new Set(marcadas)
    if (novas.has(chave(i))) novas.delete(chave(i))
    else novas.add(chave(i))
    marcar(novas)
  }
  async function excluir(linhas) {
    const total = linhas.length
    const quantidade = total === 1 ? '1 registro' : total + ' registros'
    if (!window.confirm('Excluir ' + quantidade + ' e as fotos anexadas? Esta ação não pode ser desfeita.'))
      return
    aguardar(true)
    avisar('')
    try {
      await api('excluir', {
        fotos: linhas.filter((i) => i.foto_id).map((i) => i.foto_id),
        envios: linhas.filter((i) => !i.foto_id).map((i) => String(i.id)),
        confirmar: total
      })
      const removidas = new Set(linhas.map(chave))
      marcar(new Set([...marcadas].filter((id) => !removidas.has(id))))
      aoExcluir(removidas)
    } catch (e) {
      avisar(e.message)
    } finally {
      aguardar(false)
    }
  }

  const dadosImpressao = impressao || { lista, data, emitidoEm: null }
  const gruposImpressao = ['nb', 'divine', null]
    .map((perfil) => ({
      perfil,
      titulo: perfis[perfil] || 'Sem perfil',
      linhas: dadosImpressao.lista.filter((i) => (i.perfil || null) === perfil)
    }))
    .filter((grupo) => grupo.linhas.length)
  const dataImpressao = dadosImpressao.data
    ? new Date(dadosImpressao.data + 'T12:00:00-03:00').toLocaleDateString('pt-BR', { timeZone: fuso })
    : ''
  const emissao = dadosImpressao.emitidoEm
    ? new Date(dadosImpressao.emitidoEm).toLocaleString('pt-BR', { timeZone: fuso })
    : ''
  const atual = lista.find((i) => chave(i) === aberta)
  function mostrar(i) {
    abrir(chave(i))
    ampliar(false)
    modal.current.showModal()
  }
  return (
    <div className="folha">
      {podeExcluir && selecionadas.length > 0 && (
        <div className="acoes selecao">
          <button disabled={excluindo} onClick={() => marcar(new Set())}>
            Limpar seleção
          </button>
          <button className="excluir" disabled={ocupado || excluindo} onClick={() => excluir(selecionadas)}>
            Excluir selecionados ({selecionadas.length})
          </button>
        </div>
      )}
      {erro && <p role="alert">{erro}</p>}
      <table>
        <caption>Registro de envios pela transportadora</caption>
        <thead>
          <tr>
            {['PEDIDO', 'NF', 'CLIENTE', 'VOLUME', 'TRANSPORTADORA', 'USUÁRIO'].map((titulo) => (
              <th scope="col" key={titulo}>
                {titulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lista.map((i) => (
            <tr key={chave(i)} className={i.status} onClick={() => mostrar(i)}>
              <td>
                <button type="button" aria-label={'Conferir etiqueta ' + (i.pedido || hora(i.hora))}>
                  {i.pedido || '—'}
                  <small>{estados[i.status] || 'Pendente'}</small>
                </button>
                {podeExcluir && (
                  <div className="selecao" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={'Selecionar registro ' + (i.pedido || hora(i.hora))}
                      disabled={excluindo || ocupado}
                      checked={marcadas.has(chave(i))}
                      onChange={() => alternar(i)}
                    />
                    <button className="excluir" disabled={excluindo || ocupado} onClick={() => excluir([i])}>
                      Excluir
                    </button>
                  </div>
                )}
              </td>
              <td>{i.nf || '—'}</td>
              <td>{i.cliente || '—'}</td>
              <td>{i.volume || '—'}</td>
              <td>
                {i.transportadora || '—'}
                <small>{perfis[i.perfil] || 'Sem perfil'}</small>
              </td>
              <td>
                {i.autor || i.colaborador}
                <small>{hora(i.hora)}</small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!lista.length && <p>Nenhum registro.</p>}

      <div className="impressao" aria-hidden="true">
        {gruposImpressao.map((grupo) => (
          <section className="folha-impressa" key={grupo.perfil || 'sem-perfil'}>
            <header>
              <div>
                <h2>Registro de envios pela transportadora</h2>
                <p>{grupo.titulo} · {dataImpressao}</p>
              </div>
              <p>{grupo.linhas.length} registro{grupo.linhas.length === 1 ? '' : 's'}{emissao ? ' · emitido em ' + emissao : ''}</p>
            </header>
            <table>
              <thead>
                <tr>
                  {['PEDIDO', 'NF', 'CLIENTE', 'VOLUME', 'TRANSPORTADORA', 'USUÁRIO', 'STATUS'].map((titulo) => (
                    <th scope="col" key={titulo}>{titulo}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grupo.linhas.map((i) => (
                  <tr key={chave(i)}>
                    <td>{i.pedido || '—'}</td>
                    <td>{i.nf || '—'}</td>
                    <td>{i.cliente || '—'}</td>
                    <td>{i.volume || '—'}</td>
                    <td>{i.transportadora || '—'}</td>
                    <td>{i.autor || i.colaborador || '—'}<small>{hora(i.hora)}</small></td>
                    <td>{estados[i.status] || 'Pendente'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
      <dialog ref={modal} aria-label="Conferir etiqueta" onClose={() => abrir(null)}>
        <button type="button" onClick={() => modal.current.close()}>
          Fechar
        </button>
        {atual && (
          <>
            <div className="detalhes">
              <strong>
                {estados[atual.status] || 'Pendente'} · {atual.autor || atual.colaborador}
              </strong>
              <p>
                Pedido {atual.pedido || '—'} · NF {atual.nf || '—'} · Rastreio {atual.codigo_rastreio || '—'}
              </p>
              <p>
                {atual.cliente} · Volume {atual.volume || '—'} · {atual.transportadora}
              </p>
              {atual.campos && atual.envio_id && (
                <details>
                  <summary>Leitura original</summary>
                  <p>
                    {['pedido', 'nf', 'cliente', 'volume', 'transportadora', 'codigo_rastreio']
                      .map((k) => atual.campos[k] || '—')
                      .join(' · ')}
                  </p>
                </details>
              )}
              {atual.motivo && <p>{atual.motivo}</p>}
              {conferir && elegivel(atual) && (
                <button
                  disabled={ocupado}
                  onClick={() => {
                    modal.current.close()
                    conferir(atual)
                  }}
                >
                  Conferir campos
                </button>
              )}
            </div>
            {atual.foto_id ? (
              <button
                className={zoom ? 'zoom' : ''}
                aria-label="Alternar ampliação"
                onClick={() => ampliar(!zoom)}
              >
                <img src={'/api/fotos?id=' + atual.foto_id} alt="Etiqueta" />
              </button>
            ) : (
              <p>Registro sem foto.</p>
            )}
          </>
        )}
      </dialog>
    </div>
  )
}
