import { t } from '../lib/i18n';
import { Component, type ReactNode } from 'react';
export class RemoteEditorBoundary extends Component<
  { children: ReactNode; onClose: () => void },
  { error?: string }
> {
  state: { error?: string } = {};
  static getDerivedStateFromError(error: unknown) {
    return { error: String(error) };
  }
  render() {
    return this.state.error ? (
      <div className="remote-editor-load-error" role="alert">
        <strong>{t('编辑器加载失败')}</strong>
        <p>{this.state.error}</p>
        <p>{t('已有文档内容仍保留在内存中。')}</p>
        <button onClick={this.props.onClose}>{t('关闭编辑器')}</button>
      </div>
    ) : (
      this.props.children
    );
  }
}
