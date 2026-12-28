import Head from 'next/head'
import { useEffect, useRef, useState } from 'react'
import { Camera, Upload, Package, History, RefreshCw, Check, PenLine } from 'lucide-react'
import { transportadoras } from '../lib/campos'

const vazio = { codigo_rastreio: '', pedido: '', nf: '' }

async function reduzir(arquivo) {
  const url = URL.createObjectURL(arquivo)
  try {
    const imagem = new Image()
    imagem.src = url
    await imagem.decode()
    const canvas = document.createElement('canvas')
    const escala = Math.min(1, 2200 / Math.max(imagem.width, imagem.height))
    canvas.width = imagem.width * escala
    canvas.height = imagem.height * escala
    canvas.getContext('2d').drawImage(imagem, 0, 0, canvas.width, canvas.height)
    for (const qualidade of [0.91, 0.78, 0.6]) {
      const foto = canvas.toDataURL('image/jpeg', qualidade)
      if (foto.length < 3900000 && foto.startsWith('data:image/jpeg')) return foto
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function api(rota, dados) {
  let resposta
  try {
    resposta = await fetch('/api/' + rota, {
      signal: AbortSignal.timeout(30000),
      ...(dados && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados) })
    })
  } catch {
    throw new Error('Sem resposta do servidor. Verifique a conexão e tente novamente.')
  }
  const corpo = await resposta.json().catch(() => null)
  if (!resposta.ok || !corpo) throw new Error(corpo?.erro || 'Falha no servidor. Tente novamente.')
  return corpo
}

function Recentes() {
  const [lista, listar] = useState([])
  const [aviso, avisar] = useState('Carregando…')
  async function atualizar() {
    avisar('Carregando…')
    try {
      const registros = await api('envios')
      listar(registros)
      avisar(registros.length ? '' : 'Nenhum envio registrado ainda.')
    } catch (e) { avisar(e.message) }
  }
  useEffect(() => { atualizar() }, [])
  return <section>
    <header><h2><History />Envios recentes</h2>
      <button type="button" aria-label="Atualizar envios" onClick={atualizar} disabled={aviso === 'Carregando…'}><RefreshCw size={18}/></button>
    </header>
    {aviso && <p role="status">{aviso}</p>}
    {lista.map(item => <article key={item.id}>
      <header><strong>{item.codigo_rastreio}</strong>
        <time>{new Date(item.data_hora).toLocaleString('pt-BR', {dateStyle:'short', timeStyle:'short'})}</time>
      </header>
      <div>Pedido {item.pedido || '—'} · NF {item.nf || '—'}</div>
      <small>{item.transportadora} · {item.colaborador}</small>
    </article>)}
  </section>
}

export default function Inicio() {
  const camera = useRef(null)
  const upload = useRef(null)
  const [dados, definir] = useState({ ...vazio, colaborador: '', transportadora: transportadoras[0] })
  const [revisao, revisar] = useState(false)
  const [foto, mostrar] = useState('')
  const [ocupado, aguardar] = useState('')
  const [erro, alertar] = useState('')
  const [sucesso, confirmar] = useState('')
  const [versao, atualizar] = useState(0)

  function campo(nome) {
    return { value: dados[nome], onChange: e => definir({ ...dados, [nome]: e.target.value }) }
  }
  async function ler(evento) {
    const arquivo = evento.target.files[0]
    evento.target.value = ''
    if (!arquivo) return
    confirmar('')
    alertar('')
    revisar(true)
    aguardar('Lendo etiqueta…')
    try {
      const imagem = await reduzir(arquivo).catch(() => null)
      if (!imagem) throw new Error('Foto inválida ou muito grande. Tente um JPEG ou PNG.')
      mostrar(imagem)
      const leitura = await api('ler', { foto: imagem })
      const novos = { ...dados }
      for (const nome of Object.keys(vazio)) {
        if (!novos[nome] && leitura[nome]) novos[nome] = leitura[nome]
      }
      if (!foto && leitura.transportadora) novos.transportadora = leitura.transportadora
      definir(novos)
      if (Object.values(leitura).includes(null)) alertar('Leitura parcial. Confira os campos e a transportadora selecionada.')
    } catch (e) { alertar(e.message + ' Você pode preencher manualmente.') }
    finally { aguardar('') }
  }
  function limpar() {
    definir({ ...dados, ...vazio, transportadora: transportadoras[0] })
    mostrar('')
    revisar(false)
    alertar('')
    confirmar('')
  }
  async function salvar(evento) {
    evento.preventDefault()
    if (!revisao || ocupado) return
    aguardar('Gravando…')
    alertar('')
    try {
      await api('envios', dados)
      limpar()
      confirmar('Envio registrado com sucesso.')
      atualizar(v => v + 1)
    } catch (e) { alertar(e.message) }
    finally { aguardar('') }
  }

  return <main>
    <Head><title>Registro de envios</title></Head>
    <h1><Package size={30}/>Registro de envios</h1>
    <section>
      <h2>{revisao ? 'Confira a etiqueta' : 'Novo envio'}</h2>
      <form onSubmit={salvar} autoComplete="off">
        <fieldset disabled={!!ocupado}>
          {foto && <details><summary><img src={foto} alt="Etiqueta para conferência"/>Toque para ampliar ou reduzir</summary></details>}
          <div className="par">
            <label>Colaborador<input required maxLength={80} placeholder="Seu nome" {...campo('colaborador')}/></label>
            <label>Transportadora<select {...campo('transportadora')}>
              {transportadoras.map(t => <option key={t}>{t}</option>)}
            </select></label>
          </div>
          <input hidden type="file" accept="image/*" capture="environment" ref={camera} onChange={ler}/>
          <input hidden type="file" accept="image/*" ref={upload} onChange={ler}/>
          {!revisao && <p>Enquadre a etiqueta inteira com boa iluminação. A foto será enviada à Groq para leitura.</p>}
          <div className={revisao ? 'acoes' : 'inicio'}>
            <button className={revisao ? '' : 'principal grande'} type="button" onClick={() => camera.current.click()}><Camera/>{revisao ? 'Nova foto' : 'Fotografar etiqueta'}</button>
            <button type="button" onClick={() => upload.current.click()}><Upload size={19}/>Enviar foto</button>
            {!revisao && <button type="button" onClick={() => { revisar(true); confirmar('') }}><PenLine size={18}/>Preencher manualmente</button>}
          </div>
          {ocupado && <p role="status">{ocupado}</p>}
          {erro && <p role="alert">{erro}</p>}
          {sucesso && <p className="ok" role="status">{sucesso}</p>}
          {revisao && <>
            <label>Código de rastreio<input required maxLength={80} {...campo('codigo_rastreio')}/></label>
            <div className="par">
              <label className="pedido">Pedido · confira a escrita<input maxLength={80} {...campo('pedido')}/></label>
              <label>Nota fiscal (NF)<input maxLength={80} {...campo('nf')}/></label>
            </div>
            <p>Pedido e NF são opcionais. Informe apenas códigos, sem dados do cliente. Outra leitura só completa códigos vazios.</p>
            <div className="acoes">
              <button type="button" onClick={limpar}>Descartar</button>
              <button className="principal" type="submit"><Check/>Confirmar</button>
            </div>
          </>}
        </fieldset>
      </form>
    </section>
    <Recentes key={versao}/>
  </main>
}
