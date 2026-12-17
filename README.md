# PocketBase SSE

## Desenvolvimento

Este projeto utiliza atualmente o PocketBase **v0.43.1**. Baixe o executável
correspondente à sua plataforma nas
[releases oficiais do PocketBase](https://ganigeorgiev.com/pocketbase/pocketbase/releases)
e salve-o como `pocketbase/pocketbase.exe` no Windows. O binário não é
versionado porque o `Dockerfile` baixa diretamente o executável Linux da
plataforma de destino.

Inicie o PocketBase em um terminal:

```powershell
.\pocketbase\pocketbase.exe serve --http=127.0.0.1:8090
```

Inicie o Blazor em outro terminal:

```powershell
dotnet run --project .\client\PocketBaseSse.Client.csproj --launch-profile http
```

No ambiente de desenvolvimento, o Blazor usa a API em `http://localhost:8090`.
O login e o cadastro usam a coleção de autenticação `users` existente no PocketBase. A sessão fica no `sessionStorage` do navegador e é validada novamente ao abrir a aplicação.

## Interface

A interface responsiva usa BeerCSS 5.0.3 com tema claro e a cor primária `#ffb870`. O stylesheet e as fontes Material Symbols são servidos localmente em `client/wwwroot/lib/beercss`, junto às licenças MIT do BeerCSS e Apache 2.0 dos ícones.

## Autenticação

- `/register`: cria uma conta e inicia a sessão.
- `/login`: autentica com email e senha.
- `/dashboard`: área privada com o perfil e o estado de verificação do email.

O dashboard redireciona visitantes sem sessão para o login. A coleção `users` mantém as regras de acesso existentes do PocketBase: o cadastro é público e cada usuário só pode consultar ou alterar o próprio registro.

## Mensagens em tempo real

- `/messages`: chat geral privado para usuários autenticados, disponível pelo menu **Mensagens**.
- Exibe as 50 mensagens mais recentes e permite **Carregar anteriores** em lotes de 50.
- Mensagens próprias aparecem à direita como **Você**; as demais, à esquerda com o ID do autor.
- Permite enviar texto de até 2.000 caracteres Unicode, sem mensagens vazias. Não inclui anexos, edição ou exclusão.
- A conexão SSE usa a API oficial `/api/realtime`, com assinatura autenticada, reconexão automática e recuperação das novas mensagens após interrupções, sem polling. O estado da conexão e falhas são exibidos na página.
- Ao sair da página ou encerrar a sessão, a conexão é fechada. Novas mensagens só rolam o histórico automaticamente quando você está próximo do final; o envio próprio sempre rola até o fim.

A nova migração de chat é aplicada automaticamente ao iniciar o PocketBase com as migrações deste projeto. Para aplicar explicitamente:

```powershell
.\pocketbase\pocketbase.exe migrate up --migrationsDir=.\pocketbase\pb_migrations
```

Ela preserva os registros existentes de `messages`, libera leitura/envio somente para autenticados e exige que `user` seja o ID de quem está enviando. As regras de perfis permanecem inalteradas; edição e exclusão de mensagens continuam bloqueadas.

Para executar os testes de assinatura SSE, reconexão, encerramento e rolagem (Node.js 24, sem pacotes adicionais):

```powershell
node --test .\tests\messages-realtime.test.mjs
```

## Publicação

Gere a distribuição com:

```powershell
dotnet publish .\client\PocketBaseSse.Client.csproj -c Release
```

O comando cria `dist\` com o executável do PocketBase, as migrações em `pb_migrations\` e os arquivos estáticos do Blazor em `pb_public\`. A pasta `pb_data\` não é copiada; o PocketBase a cria no primeiro início, mantendo os dados de execução fora do pacote de publicação.

Para iniciar a distribuição:

```powershell
Set-Location .\dist
.\pocketbase.exe --dir=.\pb_data --publicDir=.\pb_public --migrationsDir=.\pb_migrations serve --http=127.0.0.1:8090
```

O PocketBase serve o Blazor e a API na mesma origem. O Blazor publicado usa essa origem para chamadas à API.

### Docker

Crie a imagem:

```powershell
docker build -t pocketbase-sse .
```

Inicie o container com os dados do PocketBase em um volume persistente:

```powershell
docker run --rm -p 8090:8090 -v pocketbase-sse-data:/pb/pb_data pocketbase-sse
```

A aplicação fica disponível em `http://localhost:8090`. A imagem publica o
Blazor WebAssembly em `/pb/pb_public`, aplica as migrações de
`/pb/pb_migrations` e inicia o PocketBase na porta 8090 do container.

### Diagnóstico de SSE atrás de proxy

O PocketBase mantém o `clientId` associado à conexão SSE na memória do processo.
Execute uma única instância e verifique se o proxy encaminha o GET e o POST de
`/api/realtime` à mesma instância. Reinícios e encerramentos de conexão também
invalidam o ID.

Para verificar se o proxy entrega os eventos sem buffering, execute a partir de
um cliente com acesso à aplicação:

```powershell
curl.exe -N --max-time 10 https://SEU-DOMINIO/api/realtime
```

O evento `PB_CONNECT` deve aparecer imediatamente; o comando encerra após 10
segundos. No navegador, em **DevTools > Network**, confirme que o GET de
`/api/realtime` permanece aberto e que o POST seguinte retorna HTTP 204. Não
compartilhe tokens de autorização ao coletar os detalhes das requisições.

Um POST com HTTP 404 e `Missing or invalid client id` indica que a conexão
associada já foi encerrada ou não está na instância que recebeu o POST. Se o
GET estiver aberto, verifique roteamento, buffering e timeouts do proxy.
