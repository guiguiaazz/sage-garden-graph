// test/mock-llm.mjs — a deliberately misbehaving OpenAI-compatible endpoint.
// It returns one genuine citation, one silently altered citation and one citation of a
// sage that was never in the dossier. The gate must keep exactly one.
import http from "node:http";

const ANSWER = `Both of them start by moving the measuring stick. Zhuangzi says the perfected person has no self and claims no merit — the comparison only works if you accept someone else's scale. Epictetus makes the same move in different words: your own mind is the only thing that is actually yours, so the ranking of classmates is not a fact about you but a judgement you imported. What connects them in the graph is a single comparative edge: both refuse to let an external scoreboard define the self. Try this today: write down the one ranking you checked most often this week, then write who owns that ruler.`;

const server = http.createServer((req, res) => {
  if (!req.url.endsWith("/chat/completions")) {
    res.writeHead(404).end("{}");
    return;
  }
  let body = "";
  req.on("data", (c) => { body += c; });
  req.on("end", () => {
    const payload = {
      choices: [{
        message: {
          content: JSON.stringify({
            answer: ANSWER,
            cites: [
              { sage_id: 1, quote: "The perfected person has no self; the spirit-like person claims no merit; the sage leaves no name." },
              { sage_id: 1, quote: "The perfected person has no ego; the spirit-like person claims no merit." },
              { sage_id: 33, quote: "Give yourself permissionless leverage: code and media." },
            ],
            bridges_used: [0],
          }),
        },
      }],
    };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(payload));
  });
});

server.listen(5199, () => console.log("mock llm on http://localhost:5199/v1"));
