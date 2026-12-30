import React, { useRef, useState } from 'react'
import { Printer } from 'lucide-react'
import { perfis } from '../lib/campos.js'
import { api, elegivel, fuso } from '../lib/cliente.js'

const hora = (data) => new Date(data).toLocaleTimeString('pt-BR', { timeZone: fuso, timeStyle: 'short' })
const chave = (i) => i.foto_id || i.id
const estados = { registrado: 'Concluído', revisao: 'Revisão', erro: 'Revisão' }

export default function Folha({ lista, conferir, ocupado, podeExcluir, aoExcluir, data, operacao, erroConsulta }) {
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
  const atual = lista.find((i) => chave(i) === aberta)
  function mostrar(i) {
    abrir(chave(i))
    ampliar(false)
    modal.current.showModal()
  }
  return (
    <div className={data ? 'folha relatorio' : 'folha'}>
      {data && (
        <header className="impressao">
          <strong>{lista.length} {lista.length === 1 ? 'registro' : 'registros'} · {operacao}</strong>
          <button className="principal" disabled={!lista.length || erroConsulta || ocupado || excluindo} onClick={() => window.print()}>
            <Printer size={18} /> Imprimir dia
          </button>
        </header>
      )}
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
        <caption>
          <span>Registro de envios pela transportadora</span>
          {data && (
            <div className="papel">
              Folha de expedição
              <small>{data.split('-').reverse().join('/')} · {operacao} · Total de registros: {lista.length}</small>
            </div>
          )}
        </caption>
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
              <td data-campo="NF">{i.nf || '—'}</td>
              <td data-campo="Cliente">{i.cliente || '—'}</td>
              <td data-campo="Volume">{i.volume || '—'}</td>
              <td data-campo="Transportadora">
                {i.transportadora || '—'}
                <small>{perfis[i.perfil] || 'Sem perfil'}</small>
              </td>
              <td data-campo="Usuário">
                {i.autor || i.colaborador}
                <small>{hora(i.hora)}</small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!lista.length && <p>Nenhum registro.</p>}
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
