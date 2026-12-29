import React, { useRef, useState } from 'react'
import { perfis } from '../lib/campos.js'
import { elegivel, fuso } from '../lib/cliente.js'

const hora = (data) => new Date(data).toLocaleTimeString('pt-BR', { timeZone: fuso, timeStyle: 'short' })
const chave = (i) => i.foto_id || i.id
const estados = { registrado: 'Concluído', revisao: 'Revisão', erro: 'Revisão' }

export default function Folha({ lista, conferir, ocupado }) {
  const modal = useRef(null)
  const [aberta, abrir] = useState(null)
  const [zoom, ampliar] = useState(false)
  const atual = lista.find((i) => chave(i) === aberta)
  function mostrar(i) {
    abrir(chave(i))
    ampliar(false)
    modal.current.showModal()
  }
  return (
    <div className="folha">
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
