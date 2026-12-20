// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './lib/api';
import type { Run, Workflow } from './lib/types';
import App from './App';
const workflow: Workflow = { id: 'deep-workflow', name: '深链工作流', createdAt: '2026-10-04T00:00:00Z', nodes: [{ id: 'text', type: 'TEXT', text: '${input.document}' }] };
function mount(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><App /></MemoryRouter></QueryClientProvider>);
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
describe('路由深链', () => {
  it('按最慢节点耗时排序，零毫秒优先于无记录且保留搜索', async () => {
    vi.spyOn(api, 'getWorkflow').mockResolvedValue(workflow);
    const run = (id: string, times: number[]): Run => ({
      id, workflowId: workflow.id, status: 'SUCCEEDED', inputs: {}, startedAt: workflow.createdAt,
      finishedAt: workflow.createdAt, lastEventSeq: 1,
      nodes: times.map((durationMs, index) => ({ id: 'node-' + index, status: 'SUCCEEDED',
        output: null, error: null, attempts: [], durationMs, attemptId: 1 })),
    });
    vi.spyOn(api, 'listRuns').mockResolvedValue([
      run('job-none', []), run('job-zero', [0]), run('job-a', [50, 50]),
      run('job-b', [1, 60]), run('other', [100]),
    ]);
    mount('/workflows/deep-workflow/runs?order=slowest&q=job');
    await screen.findByText('node-1 · 60 ms');
    const labels = () => screen.getAllByRole('link', { name: /^job-/ }).map(link => link.textContent);
    expect(labels()).toEqual(['job-b', 'job-a', 'job-zero', 'job-none']);
    expect(screen.getByText('暂无节点计时')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('运行排序'), { target: { value: '' } });
    expect(labels()).toEqual(['job-none', 'job-zero', 'job-a', 'job-b']);
    expect(screen.queryByText('node-1 · 60 ms')).toBeNull();
  });
  it('用工作流 ID 片段搜索，保留节点类型筛选', async () => {
    vi.spyOn(api, 'listWorkflows').mockResolvedValue([
      workflow,
      { ...workflow, id: 'deep-other', name: '另一类节点', nodes: [{ id: 'http', type: 'HTTP' }] },
    ]);
    mount('/workflows?q=%20DEEP-%20&type=TEXT');
    await screen.findByRole('link', { name: workflow.name }, { timeout: 10000 });
    expect(screen.queryByRole('link', { name: '另一类节点' })).toBeNull();
  });
  it('用重试深链筛选已成功的运行，关闭后保留原有查询', async () => {
    vi.spyOn(api, 'getWorkflow').mockResolvedValue(workflow);
    const run = (id: string, attemptId: number, status: Run['status']): Run => ({
      id, workflowId: workflow.id, status, inputs: {}, startedAt: workflow.createdAt,
      finishedAt: workflow.createdAt, lastEventSeq: 1,
      nodes: [{ id: 'write', status: 'SUCCEEDED', output: null, error: null, attempts: [],
        durationMs: 1, attemptId }],
    });
    vi.spyOn(api, 'listRuns').mockResolvedValue([
      run('job-a', 1, 'SUCCEEDED'), run('job-b', 2, 'SUCCEEDED'),
      run('job-c', 2, 'FAILED'), run('other', 2, 'SUCCEEDED'),
    ]);
    mount('/workflows/deep-workflow/runs?status=SUCCEEDED&q=job&retried=1');
    await screen.findByRole('link', { name: 'job-b' });
    expect(screen.getByText('1 / 4')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'job-a' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: '仅看有重试的运行' }));
    await screen.findByRole('link', { name: 'job-a' });
    expect(screen.getByText('2 / 4')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'job-c' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'other' })).toBeNull();
  });
  it('按节点 ID 搜索运行，并叠加状态条件和忽略外围空白', async () => {
    vi.spyOn(api, 'getWorkflow').mockResolvedValue(workflow);
    const run = (id: string, nodeId: string, status: Run['status']): Run => ({
      id, workflowId: workflow.id, status, inputs: {}, startedAt: workflow.createdAt,
      finishedAt: workflow.createdAt, lastEventSeq: 1,
      nodes: [{ id: nodeId, status: 'SUCCEEDED', output: null, error: null, attempts: [],
        durationMs: 1, attemptId: 1 }],
    });
    vi.spyOn(api, 'listRuns').mockResolvedValue([
      run('alpha', 'writeReport', 'SUCCEEDED'), run('beta', 'writeReport', 'FAILED'),
      run('gamma', 'prepare', 'SUCCEEDED'),
    ]);
    mount('/workflows/deep-workflow/runs?status=SUCCEEDED&q=%20REPORT%20');
    await screen.findByRole('link', { name: 'alpha' });
    expect(screen.getByRole('textbox', { name: '搜索运行或节点 ID' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'beta' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'gamma' })).toBeNull();
    expect(screen.getByText('1 / 3')).toBeTruthy();
  });
  it('直接打开运行列表并按URL筛选状态', async () => {
    vi.spyOn(api, 'getWorkflow').mockResolvedValue(workflow);
    const run = (id: string, status: Run['status']): Run => ({ id, workflowId: workflow.id, status, inputs: {}, nodes: [], startedAt: workflow.createdAt, finishedAt: workflow.createdAt, lastEventSeq: 1 });
    vi.spyOn(api, 'listRuns').mockResolvedValue([run('success-id', 'SUCCEEDED'), run('failed-id', 'FAILED')]);
    mount('/workflows/deep-workflow/runs?status=SUCCEEDED');
    await screen.findByRole('heading', { name: workflow.name });
    await screen.findByRole('link', { name: 'success-id' });
    expect(screen.queryByRole('link', { name: 'failed-id' })).toBeNull();
    expect((screen.getByRole('combobox', { name: '运行状态筛选' }) as HTMLSelectElement).value).toBe('SUCCEEDED');
    expect(screen.getByText(/最近 50 次运行/)).toBeTruthy();
  });
  it('直接打开新运行表单会建议实际引用的document输入', async () => {
    vi.spyOn(api, 'getWorkflow').mockResolvedValue(workflow);
    mount('/workflows/deep-workflow/new');
    const field = await screen.findByRole('textbox', { name: '输入名称 1' });
    expect((field as HTMLInputElement).value).toBe('document');
  });
  it('未知页面有明确返回路径', async () => {
    mount('/unregistered-page');
    expect(await screen.findByRole('heading', { name: '页面不存在' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '返回工作流' }).getAttribute('href')).toBe('/workflows');
  });
});
