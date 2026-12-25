import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ArchivedFilter, WorkflowTable, filterWorkflows, groupWorkflows, supportsArchived, type WorkflowRow,
} from './WorkflowTable';

const rows: WorkflowRow[] = [
  { id: 'a', name: 'Alt', active: true, archived: true },
  { id: 'b', name: 'Beta', active: true, archived: false },
  { id: 'c', name: 'Cäsar', active: false, archived: true },
];
const legacy: WorkflowRow[] = rows.map(({ archived: _archived, ...rest }) => rest);

function render(workflows: WorkflowRow[], showArchivedBadge: boolean) {
  return renderToStaticMarkup(createElement(WorkflowTable, {
    workflows, groups: groupWorkflows(workflows), baseUrl: 'https://n8n.example.com/', selectedIds: [],
    onSelectAll: () => {}, onSelect: () => {}, collapsedGroups: {}, onToggleGroup: () => {}, showArchivedBadge,
  }));
}

describe('archived workflows', () => {
  it('marks archived rows only', () => {
    const html = render(rows, true);
    expect(html.match(/Archiviert/g)).toHaveLength(2);
    expect(render([rows[1]], true)).not.toContain('Archiviert');
  });

  it('hides and shows archived workflows with the filter', () => {
    expect(filterWorkflows(rows, 'all', false)?.map(w => w.id)).toEqual(['b']);
    expect(filterWorkflows(rows, 'all', true)?.map(w => w.id)).toEqual(['a', 'b', 'c']);
  });

  it('select all covers the visible rows only', () => {
    const visible = filterWorkflows(rows, 'all', false) ?? [];
    expect(visible.map(w => w.id)).toEqual(['b']);
    expect(Object.values(groupWorkflows(visible)).flat().map(w => w.id)).toEqual(['b']);
  });

  it('shows neither badge nor filter without the field', () => {
    expect(supportsArchived(legacy)).toBe(false);
    expect(filterWorkflows(legacy, 'all', false)).toHaveLength(3);
    expect(render(legacy, supportsArchived(legacy))).not.toContain('Archiviert');
  });

  it('renders the filter checkbox state', () => {
    const html = renderToStaticMarkup(createElement(ArchivedFilter, { showArchived: true, onChange: () => {} }));
    expect(html).toContain('Archivierte anzeigen');
    expect(html).toContain('checked');
  });
});

describe('run stats', () => {
  it('explains never-run workflows and the active badge', () => {
    const html = render([{ id: 'x', name: 'X', active: true }], false);
    expect(html).toContain('Nie');
    expect(html).toContain('Keine gespeicherte Ausführung in n8n gefunden');
    expect(html).toContain('In n8n aktiviert: Trigger sind scharf.');
    expect(html).toContain('Kein Fehler');
  });

  it('shows unbekannt when the run stats are unavailable', () => {
    const html = render([{ id: 'x', name: 'X', active: true, runStatsAvailable: false }], false);
    expect(html.match(/unbekannt/g)).toHaveLength(2);
    expect(html).not.toContain('Nie<');
    expect(html).not.toContain('Kein Fehler');
  });
});

describe('narrow layout', () => {
  it('lets the last-run and last-error cells wrap instead of forcing horizontal scroll', () => {
    const html = render([{ id: 'x', name: 'X', active: true, lastErrorAt: new Date(Date.now() - 3 * 3_600_000).toISOString() }], false);
    expect(html).not.toMatch(/whitespace-nowrap text-sm text-muted/);
    expect(html).toContain('vor etwa 3 Stunden');
  });
});
