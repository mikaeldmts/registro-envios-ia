import React from 'react'
import {
  dataFolha,
  emissaoFolha,
  marcaStatus,
  secoesImpressao,
  totalRegistros,
  usuarioFolha
} from '../lib/impressao.js'

const colunas = ['PEDIDO', 'NF', 'CLIENTE', 'VOLUME', 'TRANSPORTADORA', 'USUÁRIO']
const texto = (valor) => (valor ? valor : '—')

export default function Impressao({ copia }) {
  if (!copia) return null
  const secoes = secoesImpressao(copia.linhas, copia.filtro)
  const dia = dataFolha(copia.data)
  const emissao = emissaoFolha(copia.quando)
  return (
    <div className="impressao" data-emissao={emissao} data-total={copia.linhas.length}>
      {secoes.map((secao, indice) => {
        const total = totalRegistros(secao.linhas.length)
        const resumo = secao.titulo + ' · ' + dia + ' · ' + total
        return (
          <section key={secao.chave} className={indice ? 'quebra' : undefined} data-operacao={secao.chave}>
            <header className="cabecalho">
              <h2>{secao.titulo}</h2>
              <p className="meta">
                {dia} · {total} · Emitido em {emissao}
              </p>
              <p className="legenda">Sem marca no pedido: concluído. Pendente e Revisão aparecem por escrito.</p>
            </header>
            <table>
              <thead>
                <tr>
                  <th className="repete" scope="colgroup" colSpan={colunas.length}>
                    {resumo}
                  </th>
                </tr>
                <tr>
                  {colunas.map((titulo) => (
                    <th scope="col" key={titulo}>
                      {titulo}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {secao.linhas.map((i, n) => {
                  const marca = marcaStatus(i.status)
                  const usuario = usuarioFolha(i)
                  return (
                    <tr key={(i.foto_id || i.id || 'linha') + '-' + n} className={marca ? 'incompleto' : 'concluido'}>
                      <td>
                        {texto(i.pedido)}
                        {marca ? <small className="marca">{marca}</small> : null}
                      </td>
                      <td>{texto(i.nf)}</td>
                      <td>{texto(i.cliente)}</td>
                      <td>{texto(i.volume)}</td>
                      <td>{texto(i.transportadora)}</td>
                      <td>
                        {usuario.nome}
                        {usuario.hora ? <small>{usuario.hora}</small> : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={colunas.length}>
                    Emitido em {emissao} · {resumo}
                  </td>
                </tr>
              </tfoot>
            </table>
            {!secao.linhas.length && <p className="vazio">Nenhum registro.</p>}
          </section>
        )
      })}
    </div>
  )
}
