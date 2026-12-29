# Teste de velocidade

Aplicação web que mede a qualidade da conexão de internet direto no navegador: ping, jitter, download e upload, com leitura em tempo real num gráfico. Feita apenas com HTML, CSS e JavaScript puro, sem frameworks, bibliotecas ou etapa de build.

## Funcionalidades

- Medição de ping e jitter
- Medição de download e upload com várias conexões em paralelo
- Gráfico em tempo real da velocidade durante cada etapa
- Histórico dos 5 últimos testes, salvo no navegador
- Cancelamento do teste a qualquer momento
- Tema claro e escuro automático, layout responsivo
- Acessibilidade: status anunciado por leitor de tela, foco visível no teclado e respeito à preferência de movimento reduzido

## Como as medições funcionam

Os testes usam os endpoints públicos de `speed.cloudflare.com` (`/__down` e `/__up`).

| Etapa | Método | Resultado |
|-------|--------|-----------|
| Ping | 9 requisições a `/__down?bytes=0`; a primeira é descartada porque inclui a abertura da conexão | Média dos tempos de resposta |
| Jitter | Diferença média entre pedidos consecutivos do ping | Variação em ms |
| Download | 4 streams paralelos de 50 MB lidos com `fetch` + `ReadableStream`, por 8 s | Mbps médio, ignorando o 1,5 s inicial |
| Upload | 4 `XMLHttpRequest` paralelos enviando 4 MB aleatórios em loop, por 8 s | Mbps médio, ignorando o 1,5 s inicial |

A velocidade é calculada como `bytes × 8 ÷ segundos ÷ 1.000.000`. O 1,5 s inicial é descartado porque a conexão ainda está acelerando (TCP slow start), o que puxaria a média para baixo.

## Estrutura

```
index.html   marcação da página e elementos de leitura
style.css    tokens de cor e tipografia, layout e temas claro/escuro
script.js    medições, gráfico em canvas e histórico
```

### script.js

- **`measurePing`:** faz as requisições sequenciais e calcula média e jitter.
- **`timedTransfer`:** função genérica que roda N workers por um tempo fixo, amostra o total de bytes a cada 150 ms e devolve a média final. Download e upload só diferem no worker que passam para ela.
- **`downloadWorker` / `uploadWorker`:** download lê o corpo da resposta em partes; upload usa `xhr.upload.onprogress`, já que o `fetch` não expõe progresso de envio.
- **`drawChart`:** desenha o gráfico em `<canvas>` com escala do eixo Y que se ajusta ao maior valor medido, curva suavizada e densidade de pixels (`devicePixelRatio`) respeitada.
- **Histórico:** `localStorage`, com leitura e escrita protegidas por `try/catch`.

## Decisões de projeto

- **Várias conexões em paralelo:** uma única conexão raramente satura links rápidos. Com 4 streams o resultado fica mais próximo da capacidade real.
- **Leitura suavizada:** a velocidade instantânea oscila bastante, então o valor exibido usa média móvel exponencial (peso 0,35 na amostra nova).
- **Dados aleatórios no upload:** evita que compressão no caminho infle o resultado.
- **Cor por etapa:** a cor da linha do gráfico e do número principal é a mesma da bolinha na linha de resultados, então a cor identifica a etapa.
- **Sem dependências:** o projeto abre direto no navegador, sem `npm` ou bundler.

## Limitações

- O ping é medido por requisição HTTP, então inclui o tempo de resposta do servidor e fica um pouco acima do ping ICMP.
- O servidor de teste é fixo (Cloudflare). Testes com escolha de servidor por proximidade, como o speedtest.net, podem mostrar valores diferentes.
- O resultado depende do navegador, do Wi-Fi e do que mais usa a rede no momento.
- Depende de acesso a `speed.cloudflare.com`; redes que bloqueiam o domínio fazem o teste falhar.

## Executar

Abra `index.html` no navegador.
