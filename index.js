'use strict';

const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { CallToolRequestSchema, ListToolsRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
const { PlaywrightAuthProvider } = require('./src/auth/playwrightAuthProvider');
const { MyBKClient } = require('./src/client/mybkClient');
const { createTools } = require('./src/tools');

const authProvider = new PlaywrightAuthProvider();
const client = new MyBKClient({ authProvider });
const tools = createTools(client, authProvider);
const server = new Server(
  { name: 'mybk-mcp', version: '2.0.0' },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: Object.entries(tools).map(([name, tool]) => ({
    name,
    description: tool.description,
    inputSchema: tool.inputSchema,
  })),
}));

server.setRequestHandler(CallToolRequestSchema, async request => {
  const tool = tools[request.params.name];
  if (!tool) throw new Error(`Unknown tool: ${request.params.name}`);
  try {
    const result = await tool.handler(request.params.arguments || {});
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  } catch (error) {
    return { content: [{ type: 'text', text: `Error: ${error.message}` }], isError: true };
  }
});

async function main() {
  await server.connect(new StdioServerTransport());
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
