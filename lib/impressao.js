import { perfis } from './campos.js'

const ordem = ['nb', 'divine']

export function dataFolha(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

export function emissaoFolha(data = new Date()) {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Fortaleza',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(data)
}

export function horarioFolha(valor) {
  if (!valor) return ''
  const data = new Date(valor)
  if (Number.isNaN(data.getTime())) return ''
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Fortaleza',
    hour: '2-digit',
    minute: '2-digit'
  }).format(data)
}

// Só o incompleto leva marca. Concluído fica sem texto para não parecer pendência.
export function marcaStatus(status) {
  if (status === 'registrado') return ''
  if (status === 'revisao' || status === 'erro') return 'Revisão'
  return 'Pendente'
}

export function totalRegistros(n) {
  return n === 1 ? '1 registro' : n + ' registros'
}

// Concluído é só o registrado. Revisão, erro e processamento contam como pendentes.
export function contagemRegistros(linhas = []) {
  const total = linhas.length
  const concluidos = linhas.filter((i) => i?.status === 'registrado').length
  return { total, concluidos, pendentes: total - concluidos }
}

export function usuarioFolha(item) {
  const nome = String(item?.autor || item?.colaborador || '').trim() || '—'
  return { nome, hora: horarioFolha(item?.hora) }
}

export function secoesImpressao(linhas, filtro) {
  if (Object.hasOwn(perfis, filtro || '')) {
    return [{ chave: filtro, titulo: perfis[filtro], linhas }]
  }
  const grupos = new Map()
  for (const linha of linhas) {
    const chave = Object.hasOwn(perfis, linha?.perfil || '') ? linha.perfil : 'sem-perfil'
    if (!grupos.has(chave)) grupos.set(chave, [])
    grupos.get(chave).push(linha)
  }
  if (!grupos.size) return [{ chave: 'todas', titulo: 'Todas as operações', linhas: [] }]
  const chaves = [
    ...ordem.filter((k) => grupos.has(k)),
    ...[...grupos.keys()].filter((k) => !ordem.includes(k) && k !== 'sem-perfil'),
    ...(grupos.has('sem-perfil') ? ['sem-perfil'] : [])
  ]
  return chaves.map((chave) => ({
    chave,
    titulo: chave === 'sem-perfil' ? 'Sem perfil' : perfis[chave] || 'Sem perfil',
    linhas: grupos.get(chave)
  }))
}
