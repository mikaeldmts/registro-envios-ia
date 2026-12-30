# Registro de envios

Aplicativo mobile-first em Next.js com APIs Node.js, Neon PostgreSQL e leitura de etiquetas pela Muza e pela Groq. Use Node.js 24 e npm.

## Configuração

```sh
npm ci
cp .env.example .env.local
openssl rand -hex 32
```

Preencha `.env.local` com valores próprios. Use a saída aleatória do último comando para o segredo da sessão. Os exemplos são fictícios e públicos. Nunca os reutilize em produção. Reinicie o servidor depois de alterar as variáveis.

| Variável no servidor | Finalidade |
| --- | --- |
| `DATABASE_URL` | URL PostgreSQL do Neon. Prefira o endpoint pooled com TLS verificado. |
| `MUZA_API_TOKEN` | Segredo exclusivo da Muza. Ausente ou vazio desativa a API da Muza e mantém a Groq como leitora direta. |
| `MUZA_API_KEY` | Chave exclusiva da Muza para analisar fotos pendentes e em revisão. Ausente ou vazia desativa `/api/muza/analise`. Não substitui `MUZA_API_TOKEN`. |
| `MUZA_JANELA_SEGUNDOS` | Prioridade antes do primeiro claim. Padrão de **120 segundos** (1 a 240). |
| `MUZA_CLAIM_SEGUNDOS` | Prazo para baixar, ler e enviar a leitura a partir de cada claim. Padrão de **180 segundos** (1 a 210). |
| `MUZA_REIVINDICACAO_SEGUNDOS` | Tempo para reivindicar de novo após a primeira expiração. Padrão de **3 segundos** (1 a 30). |
| `GROQ_API_KEY` | Acesso a `qwen/qwen3.8-27b` no endpoint OpenAI da Groq. Sem chave, a foto fica salva e a conferência manual continua disponível. |
| `GROQ_API_KEY_2`, `GROQ_API_KEY_3`, `GROQ_API_KEY_4`, `GROQ_API_KEY_5`, `GROQ_API_KEY_6` | Chaves adicionais opcionais da Groq, usadas em ordem numérica. |
| `LOGIN_ADMIN` | Login reservado ao administrador, diferente dos logins da equipe. |
| `SENHA_ADMIN` | Senha forte e exclusiva do administrador. Sem um dos dois valores, a tela avisa que o admin está indisponível. Contas comuns existentes continuam funcionando. |
| `SESSION_SECRET` | Segredo aleatório com pelo menos 32 caracteres. Obrigatório para entrar. Trocar o segredo invalida as sessões existentes. |

Rode `npm run dev` e abra [localhost:3000](http://localhost:3000). Use HTTPS no celular, inclusive para acessar a câmera. Para validar, rode `npm test` e `npm run build`. Use `npm start` após o build. Os testes usam PostgreSQL em memória (PGlite) e simulam a Groq.

Na Vercel, use o preset Next.js, a branch `main` e as variáveis em Production, sem prefixo público. Faça novo deploy após configurá-las. A primeira conexão inicializa tabelas e índices automaticamente, preservando `envios`. O usuário do banco precisa de permissão para criar e alterar tabelas e criar índices, usar sequências, consultar, inserir, atualizar e excluir sessões. Valide com etiquetas fictícias antes de usar dados pessoais.

## Fila prioritária da Muza

### Ativação segura

1. Mikael deve gerar 32 bytes aleatórios no gerador do cofre de segredos ou com `openssl rand -hex 32` em terminal privado, sem gravação de sessão. Use um valor exclusivo para este serviço.
2. No projeto da Vercel, em **Settings → Environment Variables**, cadastrar `MUZA_API_TOKEN` como variável sensível de servidor em Production. Para a análise de pendências, cadastrar também `MUZA_API_KEY`, com outro valor aleatório exclusivo. Não usar prefixo público. Os três tempos são opcionais e aceitam segundos inteiros. Valores ausentes, vazios ou fora da faixa usam o padrão de cada variável. Se `MUZA_JANELA_SEGUNDOS` já estiver definida como `10`, remova a variável ou altere para `120` para usar o novo prazo. Faça novo deploy após alterar a configuração.
3. Compartilhar o mesmo item pelo cofre seguro com a identidade de serviço da Muza. A Muza deve ler o segredo do cofre em execução. Não enviar em chat, commit, URL, logs ou captura de tela. Desativar a gravação de cabeçalhos de autenticação, claims, imagens e respostas sensíveis também no cliente e nos proxies.
4. Configurar a Muza para consultar a fila via HTTPS, por exemplo a cada 2 segundos enquanto houver trabalho. Validar com etiquetas fictícias nas duas operações. Para desativar, remover o token e publicar novamente. A Groq e a conferência manual continuam disponíveis.

### Prioridade e recuperação

O upload salva o JPEG antes de qualquer leitura. Com o token ativo, fotos novas entram na fila da Muza por 120 segundos por padrão. O banco define o prazo e a ordem, começando pela captura mais antiga. O histórico anterior à ativação permanece disponível para reanálise manual.

Cada reserva dura 180 segundos por padrão, contados a partir da reivindicação mesmo que a janela inicial termine antes. Se expirar, a foto volta à fila por mais 3 segundos para uma segunda reserva. Sem nova reserva ou no vencimento da segunda, a Groq assume. Uma devolução explícita libera a Groq imediatamente. Uma leitura com transportadora reconhecida e rastreio registra mesmo com campos vazios; os campos que faltarem ficam nulos para completar depois. Sem transportadora reconhecida ou sem rastreio, a foto vai para revisão sem tentativa automática. Em **Processar um**, os campos aguardam confirmação humana. A confirmação manual invalida a reserva.

O servidor usa `waitUntil` da Vercel para disparar a reserva da Groq após o prazo, inclusive se a tela fechar. O acompanhamento pelo navegador também pode dispará-la após o prazo. Um UPDATE condicional evita leitura em duplicidade. Os prazos ficam no PostgreSQL. Se a execução for interrompida e o navegador também fechar, use **Reanalisar fotos do dia** para retomar pendências. Os temporizadores dependem da duração permitida pela hospedagem. As rotas de upload e da Muza solicitam 300 segundos de execução na Vercel. Cada etapa tem seu próprio temporizador, com até 240 segundos de espera e 60 segundos de margem para a leitura e o banco. O navegador acompanha a foto enquanto a tela estiver aberta e o servidor indicar espera, sem bloquear novas capturas.

### Contrato da API de serviço

Enviar `Authorization: Bearer <token do cofre>` em todas as chamadas, sem cookie de usuário. Para operações sobre uma reserva, enviar também `X-Muza-Claim: <claim recebido>`. Usar JSON nos POSTs. O servidor guarda somente o hash do claim e nunca o inclui na listagem. Sem token configurado a API responde 404. Falha de autenticação retorna 401 e reserva inválida, vencida ou já consumida retorna 409.

| Método e caminho | Entrada e resposta |
| --- | --- |
| `GET /api/muza/pendentes` | Até 100 fotos disponíveis, somente `id`, `perfil` (`nb` para NB J&T ou `divine` para Divine Pro), `criado_em`, `status`, `tentativas` e `origem`. |
| `POST /api/muza/claim` | Enviar `{}`. Retorna `foto` com metadados e `claim_ate`, junto de `claim` no nível superior. Sem trabalho retorna `{"foto":null}`. A reserva é atômica, mesmo com vários consumidores. |
| `GET /api/muza/imagem?id=<uuid>` | Exige claim. Devolve somente o JPEG reservado, com `Cache-Control: private, no-store`. |
| `POST /api/muza/leitura` | Exige claim. Enviar `id`, `campos` e, opcionalmente, `incertos`. Retorna `status='registrado'` quando reconhece a transportadora e há rastreio, mesmo com campos vazios; sem isso retorna `revisao`. Consome o claim. |
| `POST /api/muza/devolver` | Exige claim. Enviar somente `id`. Registra falha, consome o claim e retorna `status` igual a `pendente`. |

Exemplo fictício de leitura parcial. Enviar identificadores como texto para preservar zeros. Informar somente o nome do destinatário, sem endereço, telefone ou documento. Usar `null` quando não houver certeza. Campos listados em `incertos` são descartados mesmo se preenchidos.

```json
{
  "id": "00000000-0000-4000-8000-000000000001",
  "campos": {
    "pedido": "00123",
    "nf": null,
    "cliente": "Pessoa Fictícia",
    "volume": "1/2",
    "transportadora": "J&T Express",
    "codigo_rastreio": "FICTICIO123"
  },
  "incertos": ["nf"]
}
```

A auditoria usa `origem` (muza, groq ou manual) e `concluida_em` em fotos e envios. A foto mantém o contador de tentativas, o início da última leitura e os horários da última reivindicação e falha da Muza. Um envio completo já existente preserva sua autoria e origem ao receber outra foto.

### Análise de pendências sem Groq

A rota `GET/POST /api/muza/analise` usa `MUZA_API_KEY`, sem cookie de usuário e sem reserva. Enviar `Authorization: Bearer <chave>` ou `X-API-Key: <chave>`. Sem chave configurada a rota responde 404; chave ausente ou errada responde 401. Ela não chama a Groq. A Groq continua como contenção apenas na foto nova, depois da janela da fila prioritária.

- `GET /api/muza/analise` lista até 20 fotos, da mais antiga para a mais nova, com `id`, `perfil`, `status`, `revisao`, `criado_em`, `dia`, `tentativas`, `origem`, `ultimo_erro`, `envio_id`, `codigo_rastreio`, `campos` e `imagem` em data URL JPEG. Por padrão lista fotos pendentes ou em revisão; ficam fora concluídas, em processamento ativo ou com reserva ativa. Usar `?id=<uuid>` para uma foto, `?perfil=nb` ou `?perfil=divine` para filtrar, `?limite=1..20` (padrão 5), `?offset=N` (padrão 0) e `?estado=todos` para listar fotos de qualquer estado, inclusive concluídas e registradas. A paginação usa `X-Total-Count` na resposta. `?id=` com `estado=todos` encontra também fotos concluídas.
- `POST /api/muza/analise` recebe `id`, `campos` com `pedido`, `nf`, `cliente`, `volume` e `transportadora`, e opcionalmente `incertos`. A gravação preenche campos vazios na foto e no envio vinculado e corrige valores errados quando o registro não é manual. Valores existentes de registros com `origem='manual'` não mudam, e `origem='manual'` é preservada. Funciona também em registros já concluídos. Com envio vinculado, a foto retorna `status='registrado'`, mesmo com campos vazios; sem envio vinculado, os campos ficam na foto para conferência e o retorno é `status='revisao'`. Em processamento ativo ou com reserva ativa retorna 409.

## Operação pela transportadora

O perfil recebido no upload é uma indicação inicial. A Muza deve identificar a transportadora pela imagem, mesmo que o perfil sugira outro layout. Envie `J&T Express` para NB e `Total Express` para Divine Pro. Se houver dúvida, envie `null` ou inclua `transportadora` em `incertos`. A Groq e a conferência manual com foto seguem a mesma regra. Outras transportadoras, transportadora ausente ou incerta preservam a operação e exigem revisão, mesmo com rastreio conhecido. Pedido, NF, cliente e volume podem ficar vazios e ser completados depois; o registro não fica retido em revisão por falta desses campos.

A classificação ocorre antes do vínculo pelo rastreio. O sistema reutiliza o envio da operação corrigida. Um rastreio já usado em outra operação mantém a foto para revisão sem alterar aquele envio. Quando a própria foto já está vinculada a um envio incompleto, a correção preserva o identificador do envio e move os anexos desse envio juntos. O perfil anterior perde acesso. Fotos antigas sem perfil continuam restritas ao admin.

A tabela `correcoes_perfil` registra o identificador da foto, perfis anterior e corrigido, transportadora, leitor (muza, groq ou manual) e data da mudança. O histórico é removido junto com a foto. Não há reclassificação em massa na migração.

## Rotação de chaves da Groq

Configure de uma a seis chaves no servidor, sem prefixo `NEXT_PUBLIC_`. Cada leitura começa na primeira chave disponível, na ordem da tabela. Variáveis ausentes, vazias, repetidas ou com marcadores como `placeholder`, `sua_chave_aqui` ou `gsk_xxxxx` são ignoradas.

Em caso de limite (HTTP 429), cota, autenticação ou permissão da chave, o servidor tenta a próxima com a mesma foto salva e o mesmo perfil. Cada chave é usada no máximo uma vez por leitura, com 20 segundos no total. Erros de imagem ou de conexão não disparam rotação. Chaves da mesma organização podem compartilhar limites.

Se não houver chave disponível ou todas forem recusadas, a foto fica pendente. A fila pausa as leituras e mantém os uploads. Após corrigir o acesso ou renovar a cota, use **Reanalisar fotos do dia**. O sistema não exibe chaves nem repassa mensagens de erro do provedor.

## Acesso

O primeiro login do administrador cria sua linha em `usuarios`. A credencial de admin é verificada pelas variáveis a cada login. Somente o administrador usa **Contas** para criar, desativar ou reativar usuários comuns. Logins são normalizados para minúsculas. As senhas iniciais têm entre 8 e 512 caracteres. O banco guarda hashes scrypt com sal aleatório. Não existe cadastro público.

Selecione **NB (J&T)** ou **Divine Pro** ao criar a conta. Após a atualização, o admin deve atribuir a operação das contas antigas em **Contas** antes de elas acessarem os registros. A migração aditiva ocorre na primeira conexão. Fotos e envios antigos sem perfil ficam restritos ao admin. O admin escolhe a operação na tela inicial para fotografar e pode filtrar a tabela por operação. A reanálise usa o perfil salvo na foto (NB para fotos antigas sem perfil).

Na NB, confira o pedido manuscrito perto do logo J&T e a NF pequena no rodapé. Na Divine Pro, confira os números impressos junto ao QR code e ao código de barras da Total Express.

A sessão usa token aleatório de 256 bits, com HMAC no banco, validade de 12 horas e cookie HttpOnly, SameSite=Lax e Secure em produção. Sair ou desativar a conta revoga o acesso. Ao mudar a senha de admin, troque também `SESSION_SECRET` se precisar encerrar as sessões atuais.

## Operação

- **Processar um** salva a foto, faz a leitura e aguarda confirmação. Confira especialmente o pedido manuscrito. Outra leitura preenche campos vazios e deixa a foto anterior no histórico. Cancelar a conferência mantém a foto salva. Também é possível preencher sem foto. O rastreio é obrigatório. Sem foto, a transportadora também é obrigatória. Pedido e NF são opcionais na confirmação manual. Códigos aceitam até 80 caracteres, letras sem acento, números, ponto, barra, hífen e sublinhado.
- **Processar em lote** mantém a câmera aberta quando disponível. Se o navegador bloquear a câmera, use o seletor. O contador distingue capturas de fotos salvas. Encerre o lote para acompanhar o resumo. Aguarde os uploads e reenvie os que falharem antes de sair. Cada captura tem identificador próprio para repetir o envio com segurança.
- **Flash no lote** alterna entre desligado, automático (só no escuro) e lanterna contínua. O botão só aparece em câmeras compatíveis e pode ficar indisponível no iPhone com Safari.
- **Registros do dia** usa o dia de chegada da foto ao banco em America/Fortaleza. Envios sem foto usam a data de registro. Toque para consultar, ampliar ou resolver pendências. A tabela mostra uma linha por foto com o login de quem fotografou. No topo da lista, um contador mostra o total de registros, separados em concluídos e pendentes, e é atualizado junto com a tela. Amarelo indica pendência, verde indica conclusão e salmão indica revisão. A fila atualiza a tabela no lote e a consulta diária é renovada a cada quatro segundos.
- **Imprimir folha** fica no topo de Registros do dia e imprime só a operação e o dia que estão na tela no instante do clique. A fila pode continuar atualizando; a prévia não troca as linhas. A folha é A4 paisagem, sem fotos, sem navegação, sem botões e sem seleção. O título traz a operação, a data em Fortaleza e o total. Em **Todas**, NB (J&T), Divine Pro e registros antigos sem perfil começam cada um em página nova, com total próprio. Pendente e Revisão saem escritos na coluna do pedido; linha sem essa marca está concluída. O cabeçalho da tabela repete em cada página. Emissão e número de página aparecem no rodapé quando o navegador permite.
- **Reanalisar fotos do dia** tenta apenas fotos sem registro ou com registro incompleto. Isso inclui fotos aguardando conferência individual. O modo automático registra com os campos lidos quando reconhece a transportadora e há rastreio. Campos vazios ou incertos ficam nulos e podem ser completados depois em nova leitura. Um rastreio já cadastrado na mesma operação vincula a foto ao envio correspondente e preserva os valores preenchidos. O rastreio continua único no banco. Conflitos entre operações não vinculam fotos nem compartilham dados. Sem foto, repetir rastreio retorna conflito. O relatório conta fotos, inclusive as vinculadas a envios existentes.
- O navegador mantém filas separadas de upload e leitura. Com a Muza ativa, cada foto é acompanhada independentemente. Uma leitura interrompida no servidor pode ser retomada após dois minutos.

## Exclusão de registros

O admin sempre pode excluir. Em **Contas**, marque **Permitir excluir registros e fotos** na criação ou altere a permissão de uma conta existente. O padrão é desativado. A API verifica a permissão e a operação em cada exclusão.

Na tabela do lote ou do dia, use **Excluir** na linha ou marque várias linhas e use **Excluir selecionados**. Confira a quantidade antes de confirmar. A exclusão é permanente e inclui as fotos selecionadas. Quando várias fotos compartilham um rastreio, o envio permanece até a última foto ser excluída. Se qualquer linha estiver fora do acesso da conta ou indisponível, nenhuma será removida.

## Privacidade e limites

As fotos contêm dados pessoais. A rota `/api/fotos` exige sessão, responde com `private, no-store` e não oferece URL pública. A Muza pode baixar a imagem inteira durante a reserva. Quando a Groq faz a leitura, ela também recebe a imagem inteira. O prompt pede apenas pedido, NF, nome do destinatário, volume, transportadora e rastreio, mas a IA pode errar. Cubra dados desnecessários, confira as políticas do provedor e defina uma política de retenção e descarte para fotos, registros e backups. Não há exclusão automática de fotos. Restrinja contas à equipe autorizada e considere limitar tentativas de login na infraestrutura.

O navegador reduz o lado maior para até 1.600 px e gera JPEG com qualidade inicial 0,8. Cada imagem ocupa espaço em `bytea` no Postgres, além de índices, WAL e backups. Por exemplo, 10 mil fotos de 300 KB somam cerca de 3 GB apenas de imagens. Monitore o plano Neon e considere object storage privado com acesso autenticado se o volume crescer.

As filas rodam na aba aberta, sem trabalhador persistente nem limite global entre dispositivos. Fechar ou recarregar perde alterações ainda não confirmadas e fotos que não terminaram o upload. As fotos já salvas sobrevivem a falhas da IA e podem ser recuperadas por dia. A câmera do aparelho pode guardar cópias locais. Não há decodificador dedicado de códigos de barras.

deploy: login, fotos persistentes, lote e recheck (28/12/2026).
deploy: flash automático e lanterna no lote (28/12/2026).
