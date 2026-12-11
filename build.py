#!/usr/bin/env python3
"""
build.py — Alteryx Data Platform Mapper build script
Reads src/ and stamps out both deliverable HTML files.
Usage: python build.py
"""

import json
import os
import sys

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
ROOT     = os.path.dirname(os.path.abspath(__file__))
SRC      = os.path.join(ROOT, 'src')
TEMPLATE = os.path.join(SRC, 'templates', 'base.html')
PLATFORMS_DIR = os.path.join(SRC, 'platforms')

def read(path):
    with open(path, 'r', encoding='utf-8') as f:
        return f.read()

# ---------------------------------------------------------------------------
# CSS token substitution
# ---------------------------------------------------------------------------
def apply_colors(css, colors):
    mapping = {
        '{{PRIMARY}}':                    colors['primary'],
        '{{SECONDARY}}':                  colors['secondary'],
        '{{HEADER_BG}}':                  colors['headerBg'],
        '{{HEADER_BORDER}}':              colors['headerBorder'],
        '{{FOOTER_BG}}':                  colors['footerBg'],
        '{{FOOTER_BORDER}}':              colors['footerBorder'],
        '{{LINK_COLOR}}':                 colors['linkColor'],
        '{{TAB_ACTIVE_BADGE_BG}}':        colors['tabActiveBadgeBg'],
        '{{TAB_ACTIVE_BADGE_COLOR}}':     colors['tabActiveBadgeColor'],
        '{{DROPZONE_HOVER_BG}}':          colors['dropzoneHoverBg'],
        '{{INFO_ALERT_BG}}':              colors['infoAlertBg'],
        '{{INFO_ALERT_BORDER}}':          colors['infoAlertBorder'],
        '{{INFO_ALERT_LEFT_BORDER}}':     colors['infoAlertLeftBorder'],
        '{{INFO_ALERT_COLOR}}':           colors['infoAlertColor'],
        '{{STAT_CARD_PRIMARY_COLOR}}':    colors['statCardPrimaryColor'],
        '{{SOURCE_NAME}}':                colors['sourceName'],
        '{{FIELD_NAME}}':                 colors['fieldName'],
        '{{WORKFLOW_TAG_BG}}':            colors['workflowTagBg'],
        '{{WORKFLOW_TAG_BORDER}}':        colors['workflowTagBorder'],
        '{{WORKFLOW_TAG_COLOR}}':         colors['workflowTagColor'],
        '{{EXPORT_FILE_CODE}}':           colors['exportFileCode'],
        '{{SECTION_TITLE}}':              colors['sectionTitle'],
        '{{JOIN_ARROW}}':                 colors['joinArrow'],
        '{{STAT_CHIP_HIGHLIGHT_BG}}':     colors['statChipHighlightBg'],
        '{{STAT_CHIP_HIGHLIGHT_BORDER}}': colors['statChipHighlightBorder'],
        '{{STAT_CHIP_HIGHLIGHT_COLOR}}':  colors['statChipHighlightColor'],
        '{{SQL_PREVIEW_BG}}':             colors['sqlPreviewBg'],
        '{{SQL_PREVIEW_BORDER}}':         colors['sqlPreviewBorder'],
        '{{BTN_GHOST_BG}}':               colors['btnGhostBg'],
        '{{BTN_GHOST_BORDER}}':           colors['btnGhostBorder'],
        '{{BTN_GHOST_HOVER_BG}}':         colors['btnGhostHoverBg'],
    }
    for token, value in mapping.items():
        css = css.replace(token, value)
    return css

# ---------------------------------------------------------------------------
# HTML token substitution
# ---------------------------------------------------------------------------
def build_platform(platform_json_path):
    p        = json.loads(read(platform_json_path))
    colors   = p['colors']
    sql      = p['sql']
    logo     = p['logo']
    ui       = p['ui']
    header   = p.get('header', {})

    # Read source files
    template = read(TEMPLATE)
    css_raw  = read(os.path.join(SRC, 'ui', 'styles.css'))
    css      = apply_colors(css_raw, colors)
    css      = css.replace('{{LOGO_HEIGHT}}', logo['height'])

    js_parser    = read(os.path.join(SRC, 'core', 'parser.js'))
    js_quarantine= read(os.path.join(SRC, 'core', 'quarantine.js'))
    js_graph     = read(os.path.join(SRC, 'core', 'graph.js'))
    js_merger    = read(os.path.join(SRC, 'core', 'merger.js'))
    js_common      = read(os.path.join(SRC, 'core', 'sql_common.js'))
    js_sap_glossary= read(os.path.join(SRC, 'core', 'sap_glossary.js'))
    js_generator   = read(os.path.join(SRC, 'core', 'sql_generator.js'))
    js_metric_views= read(os.path.join(SRC, 'core', 'metric_view_generator.js'))
    js_app       = read(os.path.join(SRC, 'ui', 'app.js'))

    delta_badge = ''
    if header.get('deltaLakeBadge'):
        delta_badge = (' <span style="background:#FF3621;color:#FFFFFF;border:1px solid rgba(255,54,33,0.6);'
                       'padding:2px 8px;border-radius:12px;font-size:10px;margin-left:6px;font-weight:700;'
                       'letter-spacing:0.05em;vertical-align:middle;">DELTA LAKE</span>')

    # SQL config as JS object (injected into page)
    sql_config_json = json.dumps(sql, indent=2)

    substitutions = {
        '{{PAGE_TITLE}}':          p['title'],
        '{{PLATFORM_ID}}':         p['id'],
        '{{PLATFORM_NAME}}':       p['name'],
        '{{PARTNER_LABEL}}':       p['partnerLabel'],
        '{{NAMESPACE_LABEL}}':     p['namespaceLabel'],
        '{{NAMESPACE_FIELD}}':     p['namespaceField'],
        '{{NAMESPACE_PLACEHOLDER}}': p['namespacePlaceholder'],
        '{{NAMESPACE_DEFAULT}}':   p['namespaceDefault'],
        '{{LOGO_SVG}}':            logo['svgInline'],
        '{{LOGO_BYLINE}}':         logo['byline'],
        '{{DELTA_BADGE}}':         delta_badge,
        '{{STYLES}}':              css,
        '{{SQL_CONFIG_JSON}}':     sql_config_json,
        '{{JS_PARSER}}':           js_parser,
        '{{JS_QUARANTINE}}':       js_quarantine,
        '{{JS_GRAPH}}':            js_graph,
        '{{JS_MERGER}}':           js_merger,
        '{{JS_SQL_COMMON}}':       js_common,
        '{{JS_SAP_GLOSSARY}}':     js_sap_glossary,
        '{{JS_SQL_GENERATOR}}':    js_generator,
        '{{JS_METRIC_VIEWS}}':     js_metric_views,
        '{{JS_APP}}':              js_app,
        '{{CATALOG_ALERT_TEXT}}':  ui['catalogAlertText'],
        '{{TRANSFORM_ALERT_TEXT}}':ui['transformAlertText'],
        '{{METRICS_ALERT_TEXT}}':  ui['metricsAlertText'],
        '{{EXPORT_TITLE}}':        ui['exportTitle'],
        '{{BRONZE_DESC}}':         ui['bronzeDesc'],
        '{{SILVER_DESC}}':         ui['silverDesc'],
        '{{GOLD_DESC}}':           ui['goldDesc'],
        '{{DROPZONE_SUBTEXT}}':    ui['dropzoneSubtext'],
    }

    html = template
    for token, value in substitutions.items():
        html = html.replace(token, value)

    # Warn on any unresolved tokens
    import re
    remaining = re.findall(r'\{\{[A-Z_]+\}\}', html)
    if remaining:
        print(f'  ⚠  Unresolved tokens: {set(remaining)}')

    out_path = os.path.join(ROOT, p['outputFile'])
    with open(out_path, 'w', encoding='utf-8') as f:
        f.write(html)
    print(f'  ✅ {p["outputFile"]}  ({len(html):,} bytes)')
    return out_path

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main():
    print('\n🔨 Alteryx Data Platform Mapper — build.py\n')
    platforms = sorted([
        os.path.join(PLATFORMS_DIR, f)
        for f in os.listdir(PLATFORMS_DIR)
        if f.endswith('.json')
    ])
    if not platforms:
        print('ERROR: No platform JSON files found in src/platforms/')
        sys.exit(1)
    for p in platforms:
        name = os.path.basename(p)
        print(f'Building {name}...')
        build_platform(p)
    print('\n✅ Build complete.\n')

if __name__ == '__main__':
    main()
