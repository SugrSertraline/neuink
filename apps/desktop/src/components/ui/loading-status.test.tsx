// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { Settings2 } from 'lucide-react';
import { expect, it } from 'vitest';
import { LoadingStatus } from './loading-status';

it('announces settings loading and switches to compact feedback without claiming progress', () => {
  const ui = render(<LoadingStatus label="正在载入设置…" icon={Settings2} />);
  const status = ui.getByRole('status');
  expect(status.textContent).toBe('正在载入设置…');
  expect(status.getAttribute('aria-busy')).toBe('true');
  expect(status.querySelector('[class~="motion-safe:animate-spin"]')).toBeTruthy();
  ui.rerender(<LoadingStatus label="正在读取配置…" />);
  expect(ui.getByRole('status').textContent).toBe('正在读取配置…');
  expect(ui.queryByRole('progressbar')).toBeNull();
  ui.unmount();
});
