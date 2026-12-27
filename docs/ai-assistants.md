# Using Effismith with an AI assistant

Effismith includes a [Model Context Protocol](https://modelcontextprotocol.io) server. An assistant such as Claude can import your table, discuss the choice of indicators and model, measure efficiency, look at single units and write up the results. The numbers come from Effismith's engine, not from the language model, and you see the same project in the app.

In the app, choose **Connect AI** and copy the configuration. From source:

```json
{
  "mcpServers": {
    "effismith": { "command": "node", "args": ["/path/to/effismith/mcp/main.ts"] }
  }
}
```

Then ask, for example:

> How efficient are the banks in ~/Downloads/banks.xlsx? Staff and branches are the inputs, loans and deposits the outputs, bad loans are undesirable. Use Effismith.

> Which provinces could save most energy, and whom should they learn from? Did productivity rise between 2015 and 2024?

| Tool | What it does |
|---|---|
| `list_projects`, `create_project`, `get_project` | Projects with their roles and options |
| `import_data`, `set_roles`, `check_data`, `correct_values`, `leave_out_rows` | Table, meaning of the columns, problems in the data |
| `measure_efficiency` | Scores, decomposition, returns to scale, rank, bootstrap |
| `compare_models` | Several models side by side: do the conclusions hold? |
| `unit_details` | Targets, gaps and reference units of one unit |
| `productivity_change` | Malmquist or Malmquist–Luenberger index and its parts |
| `explain_efficiency`, `three_stage` | Tobit, truncated regression or least squares; three-stage DEA |
| `report`, `export` | Text in English or Chinese; Word, Excel, CSV, R |
