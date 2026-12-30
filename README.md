# Registro de envios

Aplicativo mobile-first em Next.js com APIs Node.js, Neon PostgreSQL e leitura de etiquetas pela API da Muza. Use Node.js 24 e npm.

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
| `MUZA_API_KEY` | Chave de serviço da Muza para `/api/muza/analise`. |
| `AGENTE_API_KEY` | Chave independente e opcional para um agente da empresa com o mesmo acesso à análise. |
| `MUZA_API_TOKEN` | Token opcional da fila com reserva. Ativa apenas as rotas de reserva descritas abaixo. |
| `MUZA_CLAIM_SEGUNDOS` | Prazo para baixar, ler e enviar a leitura a partir de cada claim. Padrão de **180 segundos** (1 a 210). |
| `LOGIN_ADMIN` | Login reservado ao administrador, diferente dos logins da equipe. |
| `SENHA_ADMIN` | Senha forte e exclusiva do administrador. Sem um dos dois valores, a tela avisa que o admin está indisponível. Contas comuns existentes continuam funcionando. |
| `SESSION_SECRET` | Segredo aleatório com pelo menos 32 caracteres. Obrigatório para entrar. Trocar o segredo invalida as sessões existentes. |

Rode `npm run dev` e abra [localhost:3000](http://localhost:3000). Use HTTPS no celular, inclusive para acessar a câmera. Para validar, rode `npm test` e `npm run build`. Use `npm start` após o build. Os testes usam PostgreSQL em memória (PGlite).

Na Vercel, use o preset Next.js, a branch `main` e as variáveis em Production, sem prefixo público. Faça novo deploy após configurá-las. A primeira conexão inicializa tabelas e índices automaticamente, preservando `envios`. O usuário do banco precisa de permissão para criar e alterar tabelas e criar índices, usar sequências, consultar, inserir, atualizar e excluir sessões. Valide com etiquetas fictícias antes de usar dados pessoais.

## Análise pela Muza ou por um agente da empresa

A foto fica pendente no banco até a análise ou a conferência manual. Fechar a tela, deixar uma reserva expirar ou devolver a foto não dispara outra leitura. O navegador consulta o estado em `/api/ler`. Sem um consumidor externo as fotos continuam disponíveis para conferência manual.

Configure uma chave aleatória por consumidor (por exemplo, 32 bytes gerados no cofre). Guarde as chaves apenas no servidor e no cofre do respectivo serviço. Publique novamente após alterações. As duas chaves permitem ler imagens e alterar registros das duas operações. Revogue cada chave separadamente. Não registre cabeçalhos, imagens, claims ou dados pessoais em logs.

Use HTTPS e envie `Authorization: Bearer <chave>` ou `X-API-Key: <chave>` em todas as chamadas a `/api/muza/analise`. A rota responde 404 sem chaves configuradas e 401 se a credencial for inválida. Dispensa cookie e reserva.

1. Liste metadados com `GET /api/muza/analise?estado=todos&imagem=nao&limite=20&offset=0`. Avance o offset pela quantidade recebida até atingir `X-Total-Count`. A ordem é por criação e ID. O limite padrão é 5, máximo 20. Filtre por `perfil=nb`, `perfil=divine` ou `id=<uuid>`. Sem `imagem=nao`, a resposta inclui o JPEG em data URL.
2. Para trabalhar nas pendências, omita `estado=todos`. A lista padrão inclui revisão e registros com campos vazios, exceto reservas e processamento ativos. Colete os IDs antes de gravar para evitar saltos quando a lista diminuir. Mantenha no consumidor o controle das fotos já analisadas que seguem incompletas.
3. Baixe uma imagem de qualquer estado com `GET /api/muza/analise?id=<uuid>&imagem=jpeg`. O retorno é binário e privado.
4. Envie `POST /api/muza/analise` com `Content-Type: application/json` e o corpo abaixo. Use `modo` igual a `vazios` para apenas preencher lacunas ou `corrigir` (padrão) para corrigir também divergências automáticas. Valores manuais são preservados nos dois modos. Não envie campos incertos como confirmações.

```json
{
  "id": "00000000-0000-4000-8000-000000000001",
  "modo": "vazios",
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

A API combina a leitura com os campos salvos. Rastreio e transportadora reconhecida permitem criar ou vincular um envio mesmo sem pedido, NF, cliente ou volume. Um vínculo novo por rastreio preserva os valores preenchidos no envio existente. Sem identificação suficiente, complete os dados na mesma foto em outra chamada. O retorno inclui `status`, `envio_id`, `codigo_rastreio`, `campos`, `preenchidos`, `corrigidos` e `alterado`. Uma reserva ativa, processamento em andamento ou rastreio diferente do envio vinculado retorna 409. Consulte o estado antes de repetir.

## Fila com reserva exclusiva

Configure `MUZA_API_TOKEN` com outro segredo para consumidores que precisam reservar uma foto por vez. Após expiração ou devolução, a foto fica disponível novamente. A confirmação manual invalida a reserva.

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

## Operação pela transportadora

O perfil recebido no upload é uma indicação inicial. A Muza deve identificar a transportadora pela imagem, mesmo que o perfil sugira outro layout. Envie `J&T Express` para NB e `Total Express` para Divine Pro. Se houver dúvida, envie `null` ou inclua `transportadora` em `incertos`. A conferência manual com foto segue a mesma regra. Outras transportadoras, transportadora ausente ou incerta preservam a operação e exigem revisão, mesmo com rastreio conhecido. Pedido, NF, cliente e volume podem ficar vazios e ser completados depois; o registro não fica retido em revisão por falta desses campos.

A classificação ocorre antes do vínculo pelo rastreio. O sistema reutiliza o envio da operação corrigida. Um rastreio já usado em outra operação mantém a foto para revisão sem alterar aquele envio. Quando a própria foto já está vinculada a um envio incompleto, a correção preserva o identificador do envio e move os anexos desse envio juntos. O perfil anterior perde acesso. Fotos antigas sem perfil continuam restritas ao admin.

A tabela `correcoes_perfil` registra o identificador da foto, perfis anterior e corrigido, transportadora, leitor (muza, groq ou manual) e data da mudança. O histórico é removido junto com a foto. Não há reclassificação em massa na migração.

## Acesso

O primeiro login do administrador cria sua linha em `usuarios`. A credencial de admin é verificada pelas variáveis a cada login. Somente o administrador usa **Contas** para criar, desativar ou reativar usuários comuns. Logins são normalizados para minúsculas. As senhas iniciais têm entre 8 e 512 caracteres. O banco guarda hashes scrypt com sal aleatório. Não existe cadastro público.

Selecione **NB (J&T)** ou **Divine Pro** ao criar a conta. Após a atualização, o admin deve atribuir a operação das contas antigas em **Contas** antes de elas acessarem os registros. A migração aditiva ocorre na primeira conexão. Fotos e envios antigos sem perfil ficam restritos ao admin. O admin escolhe a operação na tela inicial para fotografar e pode filtrar a tabela por operação.

Na NB, confira o pedido manuscrito perto do logo J&T e a NF pequena no rodapé. Na Divine Pro, confira os números impressos junto ao QR code e ao código de barras da Total Express.

A sessão usa token aleatório de 256 bits, com HMAC no banco, validade de 12 horas e cookie HttpOnly, SameSite=Lax e Secure em produção. Sair ou desativar a conta revoga o acesso. Ao mudar a senha de admin, troque também `SESSION_SECRET` se precisar encerrar as sessões atuais.

## Operação

- **Processar um** salva a foto e permite conferência enquanto aguarda a análise. A fila com reserva aguarda confirmação humana no modo individual. Confira especialmente o pedido manuscrito. Outra leitura preenche campos vazios e deixa a foto anterior no histórico. Cancelar a conferência mantém a foto salva. Também é possível preencher sem foto. O rastreio é obrigatório. Sem foto, a transportadora também é obrigatória. Pedido e NF são opcionais na confirmação manual. Códigos aceitam até 80 caracteres, letras sem acento, números, ponto, barra, hífen e sublinhado.
- **Processar em lote** mantém a câmera aberta quando disponível. Se o navegador bloquear a câmera, use o seletor. O contador distingue capturas de fotos salvas. Encerre o lote para acompanhar o resumo. Aguarde os uploads e reenvie os que falharem antes de sair. Cada captura tem identificador próprio para repetir o envio com segurança.
- **Flash no lote** alterna entre desligado, automático (só no escuro) e lanterna contínua. O botão só aparece em câmeras compatíveis e pode ficar indisponível no iPhone com Safari.
- **Registros do dia** usa o dia de chegada da foto ao banco em America/Fortaleza. Envios sem foto usam a data de registro. Toque para consultar, ampliar ou resolver pendências. A tabela mostra uma linha por foto com o login de quem fotografou. No topo da lista, um contador mostra o total de registros, separados em concluídos e pendentes, e é atualizado junto com a tela. Amarelo indica pendência, verde indica conclusão e salmão indica revisão. A fila atualiza a tabela no lote e a consulta diária é renovada a cada quatro segundos.
- **Imprimir folha** fica no topo de Registros do dia e imprime só a operação e o dia que estão na tela no instante do clique. A fila pode continuar atualizando; a prévia não troca as linhas. A folha é A4 paisagem, sem fotos, sem navegação, sem botões e sem seleção. O título traz a operação, a data em Fortaleza e o total. Em **Todas**, NB (J&T), Divine Pro e registros antigos sem perfil começam cada um em página nova, com total próprio. Pendente e Revisão saem escritos na coluna do pedido; linha sem essa marca está concluída. O cabeçalho da tabela repete em cada página. Emissão e número de página aparecem no rodapé quando o navegador permite.

## Exclusão de registros

O admin sempre pode excluir. Em **Contas**, marque **Permitir excluir registros e fotos** na criação ou altere a permissão de uma conta existente. O padrão é desativado. A API verifica a permissão e a operação em cada exclusão.

Na tabela do lote ou do dia, use **Excluir** na linha ou marque várias linhas e use **Excluir selecionados**. Confira a quantidade antes de confirmar. A exclusão é permanente e inclui as fotos selecionadas. Quando várias fotos compartilham um rastreio, o envio permanece até a última foto ser excluída. Se qualquer linha estiver fora do acesso da conta ou indisponível, nenhuma será removida.

## Privacidade e limites

As fotos contêm dados pessoais. A rota `/api/fotos` exige sessão. Os consumidores autorizados da API de análise podem acessar a imagem inteira. Restrinja as credenciais e defina uma política de retenção de fotos, registros e backups.

O navegador reduz o lado maior para até 1.600 px e gera JPEG com qualidade inicial 0,8. Cada imagem ocupa espaço em `bytea` no Postgres, além de índices, WAL e backups. Por exemplo, 10 mil fotos de 300 KB somam cerca de 3 GB apenas de imagens. Monitore o plano Neon e considere object storage privado com acesso autenticado se o volume crescer.

As filas rodam na aba aberta, sem trabalhador persistente nem limite global entre dispositivos. Fechar ou recarregar perde alterações ainda não confirmadas e fotos que não terminaram o upload. As fotos já salvas sobrevivem a falhas da IA e podem ser recuperadas por dia. A câmera do aparelho pode guardar cópias locais. Não há decodificador dedicado de códigos de barras.
