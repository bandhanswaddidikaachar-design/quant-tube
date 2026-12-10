import { createTubePipelineServer } from "./server.mjs";

const port = Number.parseInt(process.env.QUANT_TUBE_PORT || "4330", 10);
const host = process.env.QUANT_TUBE_BIND || "127.0.0.1";

const { server } = createTubePipelineServer();
server.listen(port, host, () => {
  console.log(`[quant-tube] tube-pipeline listening on http://${host}:${port}`);
});
