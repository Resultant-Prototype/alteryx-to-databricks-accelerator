#!/usr/bin/env python3
"""
make_samples.py: generate the public demo Alteryx workflows.

Two packs, both fictional and safe to show anywhere:
  samples/sports/             ticketing, concessions, season ticket plans
  samples/manufacturing_sap/  standard SAP SD and MM tables (no client fields)

Each workflow is the shape a real Alteryx shop runs: database inputs,
a Join, a Filter or Formula, a Summarize, and an output to SQL Server.
Usage: python samples/make_samples.py
"""

import os
from xml.sax.saxutils import escape, quoteattr

ROOT = os.path.dirname(os.path.abspath(__file__))

PLUGIN = {
    'input':     'AlteryxBasePluginsGui.DbFileInput.DbFileInput',
    'join':      'AlteryxBasePluginsGui.Join.Join',
    'filter':    'AlteryxBasePluginsGui.Filter.Filter',
    'formula':   'AlteryxBasePluginsGui.Formula.Formula',
    'summarize': 'AlteryxSpatialPluginsGui.Summarize.Summarize',
    'output':    'AlteryxBasePluginsGui.DbFileOutput.DbFileOutput',
}

SIZES = {'V_WString': 255, 'Double': 8, 'Int32': 4, 'Int16': 2, 'Date': 10}


def field_xml(name, ftype):
    return f'<Field name={quoteattr(name)} size="{SIZES.get(ftype, 255)}" type="{ftype}" />'


def node(tool_id, kind, x, y, config, meta=None, annotation=''):
    meta_xml = ''
    if meta:
        fields = '\n            '.join(field_xml(n, t) for n, t in meta)
        meta_xml = f'''
        <MetaInfo connection="Output">
          <RecordInfo>
            {fields}
          </RecordInfo>
        </MetaInfo>'''
    return f'''    <Node ToolID="{tool_id}">
      <GuiSettings Plugin="{PLUGIN[kind]}">
        <Position x="{x}" y="{y}" />
      </GuiSettings>
      <Properties>
        <Configuration>
{config}
        </Configuration>
        <Annotation DisplayMode="0">
          <Name />
          <DefaultAnnotationText>{escape(annotation)}</DefaultAnnotationText>
        </Annotation>{meta_xml}
      </Properties>
    </Node>'''


def input_node(tool_id, x, y, dsn, table, fields):
    cols = ', '.join(n for n, _ in fields)
    query = f'SELECT {cols} FROM {table}'
    cfg = (f'          <Passwords />\n'
           f'          <File OutputFileName="" FileFormat="23">{escape(f"odbc:DSN={dsn}|||{query}")}</File>')
    return node(tool_id, 'input', x, y, cfg, fields, annotation=table)


def join_node(tool_id, x, y, keys):
    left  = ''.join(f'<Field field={quoteattr(k)} />' for k in keys)
    right = ''.join(f'<Field field={quoteattr(k)} />' for k in keys)
    cfg = (f'          <JoinInfo connection="Left">{left}</JoinInfo>\n'
           f'          <JoinInfo connection="Right">{right}</JoinInfo>')
    return node(tool_id, 'join', x, y, cfg, annotation=f'Join on {", ".join(keys)}')


def filter_node(tool_id, x, y, expr):
    cfg = f'          <Mode>Custom</Mode>\n          <Expression>{escape(expr)}</Expression>'
    return node(tool_id, 'filter', x, y, cfg, annotation=expr)


def formula_node(tool_id, x, y, formulas):
    rows = '\n'.join(
        f'            <FormulaField field={quoteattr(f)} type="{t}" size="{SIZES.get(t, 8)}" expression={quoteattr(e)} />'
        for f, t, e in formulas)
    cfg = f'          <FormulaFields>\n{rows}\n          </FormulaFields>'
    return node(tool_id, 'formula', x, y, cfg, annotation=', '.join(f for f, _, _ in formulas))


def summarize_node(tool_id, x, y, group_by, metrics):
    rows = [f'            <SummarizeField field={quoteattr(g)} action="GroupBy" rename={quoteattr(g)} />' for g in group_by]
    rows += [f'            <SummarizeField field={quoteattr(f)} action="{a}" rename={quoteattr(r)} />' for f, a, r in metrics]
    cfg = '          <SummarizeFields>\n' + '\n'.join(rows) + '\n          </SummarizeFields>'
    return node(tool_id, 'summarize', x, y, cfg)


def output_node(tool_id, x, y, target):
    cfg = f'          <File FileFormat="23">{escape(f"odbc:DSN=ReportingSQL|||{target}")}</File>\n          <Disable>False</Disable>'
    return node(tool_id, 'output', x, y, cfg, annotation=target)


def connections(edges):
    out = []
    for frm, to, port in edges:
        out.append(f'''    <Connection>
      <Origin ToolID="{frm}" Connection="{'Join' if port == 'from_join' else 'Output'}" />
      <Destination ToolID="{to}" Connection="{port if port in ('Left', 'Right') else 'Input'}" />
    </Connection>''')
    return '\n'.join(out)


def workflow(nodes, edges, description):
    return f'''<?xml version="1.0"?>
<AlteryxDocument yxmdVer="2024.1">
  <Nodes>
{chr(10).join(nodes)}
  </Nodes>
  <Connections>
{connections(edges)}
  </Connections>
  <Properties>
    <MetaInfo>
      <Name />
      <Description>{escape(description)}</Description>
    </MetaInfo>
  </Properties>
</AlteryxDocument>
'''


# Edge port values: 'Left' / 'Right' into a Join, 'from_join' out of a Join, None otherwise.

# ---------------------------------------------------------------------------
# Sports pack
# ---------------------------------------------------------------------------
EVENTS_BASE = [('event_id', 'V_WString'), ('event_date', 'Date'), ('season', 'Int16'),
               ('opponent', 'V_WString'), ('game_type', 'V_WString'),
               ('day_of_week', 'V_WString'), ('promotion', 'V_WString')]

SPORTS = {
    'Ticketed_vs_Scanned_Attendance.yxmd': workflow([
        input_node(1, 54, 54, 'TicketingDW', 'ticketing.ticket_sales', [
            ('ticket_id', 'V_WString'), ('event_id', 'V_WString'), ('account_id', 'V_WString'),
            ('section', 'V_WString'), ('price_code', 'V_WString'), ('ticket_type', 'V_WString'),
            ('sale_channel', 'V_WString'), ('ticket_price', 'Double'), ('scan_status', 'V_WString')]),
        input_node(2, 54, 162, 'TicketingDW', 'ticketing.events', EVENTS_BASE),
        join_node(3, 198, 102, ['event_id']),
        filter_node(4, 318, 102, '[game_type] = "Regular Season"'),
        formula_node(5, 438, 102, [('is_scanned', 'Int32', 'IIF([scan_status] = "Scanned", 1, 0)')]),
        summarize_node(6, 558, 102, ['event_date', 'opponent', 'ticket_type'], [
            ('ticket_id', 'Count', 'tickets_sold'),
            ('is_scanned', 'Sum', 'scanned_attendance'),
            ('ticket_price', 'Sum', 'ticket_revenue')]),
        output_node(7, 678, 102, 'dbo.rpt_attendance_by_game'),
    ], [(1, 3, 'Left'), (2, 3, 'Right'), (3, 4, 'from_join'), (4, 5, None), (5, 6, None), (6, 7, None)],
       'Ticketed vs. scanned attendance by game and ticket type. Feeds the attendance dashboard.'),

    'Concessions_Per_Cap.yxmd': workflow([
        input_node(1, 54, 54, 'ConcessionsDW', 'concessions.event_sales', [
            ('event_id', 'V_WString'), ('net_sales', 'Double'), ('transaction_count', 'Int32')]),
        input_node(2, 54, 162, 'TicketingDW', 'ticketing.events',
                   EVENTS_BASE + [('scanned_attendance', 'Int32')]),
        join_node(3, 198, 102, ['event_id']),
        formula_node(4, 318, 102, [('per_cap', 'Double', '[net_sales] / [scanned_attendance]')]),
        summarize_node(5, 438, 102, ['season', 'opponent', 'promotion'], [
            ('net_sales', 'Sum', 'concession_sales'),
            ('scanned_attendance', 'Sum', 'scanned_attendance'),
            ('per_cap', 'Avg', 'per_cap')]),
        output_node(6, 558, 102, 'dbo.rpt_per_cap'),
    ], [(1, 3, 'Left'), (2, 3, 'Right'), (3, 4, 'from_join'), (4, 5, None), (5, 6, None)],
       'Concessions per cap (net sales per scanned fan) by season, opponent, and promotion.'),

    'Season_Ticket_Holder_Spend.yxmd': workflow([
        input_node(1, 54, 54, 'TicketingDW', 'ticketing.season_ticket_plans', [
            ('account_id', 'V_WString'), ('season', 'Int16'), ('plan_type', 'V_WString'),
            ('seats', 'Int32'), ('plan_spend', 'Double'), ('renewal_status', 'V_WString')]),
        input_node(2, 54, 162, 'CRM', 'crm.accounts', [
            ('account_id', 'V_WString'), ('account_type', 'V_WString'),
            ('tenure_years', 'Int16'), ('region', 'V_WString')]),
        join_node(3, 198, 102, ['account_id']),
        summarize_node(4, 318, 102, ['season', 'plan_type', 'account_type'], [
            ('account_id', 'CountDistinct', 'plan_accounts'),
            ('seats', 'Sum', 'seats'),
            ('plan_spend', 'Sum', 'plan_spend')]),
        output_node(5, 438, 102, 'dbo.rpt_sth_spend'),
    ], [(1, 3, 'Left'), (2, 3, 'Right'), (3, 4, 'from_join'), (4, 5, None)],
       'Season ticket holder accounts, seats, and spend by season, plan type, and account type.'),
}

# ---------------------------------------------------------------------------
# Manufacturing / SAP pack (standard SAP ECC / S/4 tables and fields only)
# ---------------------------------------------------------------------------
MANUFACTURING = {
    'Open_Order_Backlog.yxmd': workflow([
        input_node(1, 54, 54, 'SAP_Replica', 'sap.VBAK', [
            ('VBELN', 'V_WString'), ('AUART', 'V_WString'), ('ERDAT', 'Date'),
            ('VKORG', 'V_WString'), ('KUNNR', 'V_WString'), ('WAERK', 'V_WString')]),
        input_node(2, 54, 162, 'SAP_Replica', 'sap.VBAP', [
            ('VBELN', 'V_WString'), ('POSNR', 'V_WString'), ('MATNR', 'V_WString'),
            ('WERKS', 'V_WString'), ('KWMENG', 'Double'), ('NETWR', 'Double'), ('ABGRU', 'V_WString')]),
        input_node(3, 54, 270, 'SAP_Replica', 'sap.KNA1', [
            ('KUNNR', 'V_WString'), ('NAME1', 'V_WString'), ('LAND1', 'V_WString'), ('REGIO', 'V_WString')]),
        join_node(4, 198, 102, ['VBELN']),
        join_node(5, 318, 162, ['KUNNR']),
        filter_node(6, 438, 162, 'IsEmpty([ABGRU])'),
        summarize_node(7, 558, 162, ['VKORG', 'WERKS', 'REGIO'], [
            ('NETWR', 'Sum', 'open_order_value'),
            ('KWMENG', 'Sum', 'open_order_qty'),
            ('VBELN', 'CountDistinct', 'open_orders')]),
        output_node(8, 678, 162, 'dbo.rpt_open_order_backlog'),
    ], [(1, 4, 'Left'), (2, 4, 'Right'), (4, 5, 'from_join'), (3, 5, 'Right'),
        (5, 6, 'from_join'), (6, 7, None), (7, 8, None)],
       'Open sales order backlog (not rejected) by sales org, plant, and customer region.'),

    'Supplier_Spend.yxmd': workflow([
        input_node(1, 54, 54, 'SAP_Replica', 'sap.EKKO', [
            ('EBELN', 'V_WString'), ('BSART', 'V_WString'), ('LIFNR', 'V_WString'),
            ('BEDAT', 'Date'), ('EKORG', 'V_WString')]),
        input_node(2, 54, 162, 'SAP_Replica', 'sap.EKPO', [
            ('EBELN', 'V_WString'), ('EBELP', 'V_WString'), ('MATNR', 'V_WString'),
            ('MATKL', 'V_WString'), ('WERKS', 'V_WString'), ('MENGE', 'Double'), ('NETWR', 'Double')]),
        input_node(3, 54, 270, 'SAP_Replica', 'sap.LFA1', [
            ('LIFNR', 'V_WString'), ('NAME1', 'V_WString'), ('LAND1', 'V_WString')]),
        join_node(4, 198, 102, ['EBELN']),
        join_node(5, 318, 162, ['LIFNR']),
        formula_node(6, 438, 162, [('unit_price', 'Double', '[NETWR] / [MENGE]')]),
        summarize_node(7, 558, 162, ['NAME1', 'MATKL', 'WERKS'], [
            ('NETWR', 'Sum', 'supplier_spend'),
            ('EBELN', 'CountDistinct', 'purchase_orders'),
            ('unit_price', 'Avg', 'unit_price')]),
        output_node(8, 678, 162, 'dbo.rpt_supplier_spend'),
    ], [(1, 4, 'Left'), (2, 4, 'Right'), (4, 5, 'from_join'), (3, 5, 'Right'),
        (5, 6, 'from_join'), (6, 7, None), (7, 8, None)],
       'Purchase order spend and average unit price by supplier, material group, and plant.'),
}


def main():
    for pack, flows in (('sports', SPORTS), ('manufacturing_sap', MANUFACTURING)):
        folder = os.path.join(ROOT, pack)
        os.makedirs(folder, exist_ok=True)
        for name, xml in flows.items():
            with open(os.path.join(folder, name), 'w', encoding='utf-8') as f:
                f.write(xml)
            print(f'  {pack}/{name}')


if __name__ == '__main__':
    main()
