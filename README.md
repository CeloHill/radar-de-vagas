# Radar de vagas

Encontre vagas compatíveis com o seu currículo usando a IA do seu editor de código. Você coloca o currículo em uma pasta, pede `buscar vagas` e acompanha o resultado em um painel que roda no seu computador.

![Painel com a lista de vagas, a barra de compatibilidade e os motivos de cada vaga](docs/screenshot.png)

Não tem cadastro, servidor na nuvem nem chave de API. A IA que você já usa faz a busca, um arquivo JSON guarda as vagas e uma página local mostra tudo.

## O que ele faz

- Lê o seu currículo e aponta os 5 cargos com maior aderência ao seu perfil.
- Pesquisa vagas abertas e recentes para esses cargos e abre cada link para confirmar que a vaga existe.
- Dá uma nota de compatibilidade de 0 a 100 para cada vaga, com 3 motivos pelos quais o seu perfil combina e os gaps que podem eliminar você.
- Mostra tudo em um painel onde você ordena, filtra, marca em quais vagas já se candidatou e descarta as que não interessam.

## Do que você precisa

- [Node.js](https://nodejs.org) versão 18 ou mais nova.
- Um editor com agente de IA capaz de ler as regras do projeto, pesquisar na web e rodar comandos no terminal. O projeto foi desenvolvido e testado com o Claude Code. As regras ficam em `AGENTS.md`, formato que Cursor, GitHub Copilot e Codex também leem.

Não há nada para instalar além disso. O projeto não tem dependências.

## Como usar

### 1. Crie a sua cópia

Clique em **Use this template** no topo desta página e crie um repositório **privado**. Se preferir não usar o GitHub, baixe em **Code > Download ZIP**.

Evite fazer fork: o fork de um repositório público também é público.

### 2. Coloque o seu currículo

Salve o arquivo na pasta `resume/`. Pode ser PDF, DOCX, MD ou TXT. Se a sua IA não conseguir ler o formato, cole o texto do currículo em `resume/resume.md`.

### 3. Peça a busca

Abra a pasta do projeto no seu editor e escreva para a IA:

```
buscar vagas
```

Ela apresenta os 5 cargos escolhidos, pesquisa, confere cada vaga e vai gravando o que aprova. A meta padrão é de 30 vagas. Para um primeiro teste mais rápido, peça `buscar 10 vagas`.

### 4. Abra o painel

Em um terminal, dentro da pasta do projeto:

```bash
node jobs.mjs
```

Abra o endereço que aparecer (normalmente `http://127.0.0.1:4747`). Você pode deixar o painel aberto durante a busca: as vagas aparecem sozinhas conforme a IA encontra.

## Ver o painel antes da primeira busca

O projeto traz um lote de vagas fictícias para demonstração:

```bash
node jobs.mjs add data/jobs.example.json
node jobs.mjs
```

Quando terminar de olhar, apague o arquivo `data/jobs.json` para começar do zero.

## O que você pode pedir para a IA

| Pedido | O que acontece |
| --- | --- |
| `buscar vagas` | Busca completa, até 30 vagas novas. |
| `buscar 10 vagas` | A mesma busca, com a meta que você escolher. |
| `buscar mais` | Nova rodada com os mesmos cargos, sem repetir vagas. |
| `abrir painel` | A IA sobe o painel e informa o endereço. |
| `limpar vagas` | Esvazia a lista. As vagas removidas não voltam nas próximas buscas. |
| `zerar tudo` | Apaga o histórico inteiro, inclusive a memória das vagas já vistas. |

## Como a compatibilidade é calculada

A nota é a soma de cinco critérios com pesos fixos, para que 80% signifique a mesma coisa em qualquer busca.

| Critério | Pontos |
| --- | --- |
| Requisitos obrigatórios da vaga atendidos pelo currículo | 40 |
| Senioridade e escopo compatíveis | 20 |
| Setor e tipo de empresa parecidos com a sua experiência | 15 |
| Localização, modelo de trabalho e idioma dentro das suas preferências | 15 |
| Diferenciais da vaga atendidos | 10 |

Quando falta um requisito que a vaga trata como eliminatório, a nota não passa de 59. Vagas abaixo de 50 não entram na lista.

No painel, a barra fica verde a partir de 80, amarela de 60 a 79 e cinza abaixo disso.

## Preferências de busca

Na primeira busca a IA deduz do currículo a sua cidade, o modelo de trabalho e os idiomas, e grava tudo em `data/preferences.md` junto com os 5 cargos-alvo. Edite esse arquivo à vontade (trocar um cargo, aceitar só remoto, excluir empresas) e peça `buscar mais`.

## Limpar e recomeçar

O botão **Limpar lista** do painel esvazia a lista quando você quiser, e o pedido `limpar vagas` faz o mesmo. Os links removidos ficam guardados para que as mesmas vagas não reapareçam. Para esquecer tudo, apague `data/jobs.json`.

## Privacidade

- O currículo e as vagas ficam só no seu computador. As pastas `resume/` e `data/` estão no `.gitignore`, então não vão para o GitHub nem se você fizer commit do resto.
- O painel responde apenas no seu próprio computador e não fica acessível para outros aparelhos da rede.
- As regras proíbem a IA de usar nome, e-mail, telefone ou endereço em pesquisas. Ela busca por cargo, competências e localização.
- O conteúdo do currículo é lido pela IA que você usa, como qualquer outro arquivo que você abre com ela. Vale a política de privacidade do serviço que você contratou.

## Limitações

- Alguns sites de vagas exigem login ou bloqueiam leitura automática. A IA só grava vagas cuja página conseguiu abrir, então parte das oportunidades fica de fora.
- Muitos links que aparecem em buscas na web já estão vencidos, e a IA precisa descartá-los um a um. Em um teste do projeto com o Claude Code, ela abriu 28 páginas e levou cerca de 8 minutos para aprovar 5 vagas.
- Por isso uma busca de 30 vagas leva bastante tempo e consome uma parte relevante da cota do seu plano de IA. Comece com uma meta menor.
- Muitas páginas de vaga não mostram a data de publicação. Nesse caso o painel exibe "Data não informada".
- A nota é uma estimativa. Leia a vaga antes de se candidatar.
- A qualidade do resultado depende do modelo de IA que você usa.

## Problemas comuns

**O painel mostra "Sem conexão".** A página precisa ser aberta pelo endereço que o comando `node jobs.mjs` imprime. Abrir o `index.html` com duplo clique não funciona.

**A porta está ocupada.** O painel tenta as portas seguintes sozinho. Use o endereço que aparecer no terminal.

**A IA não leu o currículo.** Cole o texto em `resume/resume.md`.

**A IA disse que não consegue pesquisar na web.** Ative a busca na web nas configurações do seu agente ou use um agente que tenha esse recurso.

**A IA ignorou as regras.** Peça: "leia o arquivo AGENTS.md e siga as regras dele".

## Para quem quer mexer no código

| Arquivo | Papel |
| --- | --- |
| `AGENTS.md` | Regras que a IA segue. É onde se ajusta o comportamento da busca. |
| `CLAUDE.md` | Importa o `AGENTS.md` para o Claude Code. |
| `jobs.mjs` | Valida e grava as vagas e serve o painel. Usa só a biblioteca padrão do Node. |
| `index.html` | O painel, com CSS e JavaScript no próprio arquivo. |
| `jobs.test.mjs` | Testes. Rode com `node --test`. |

## Licença

[MIT](LICENSE)
