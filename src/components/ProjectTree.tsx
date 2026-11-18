import { t } from '../lib/i18n';
import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  MessageSquare,
  MoreHorizontal,
  Plus,
  Settings2,
  Trash2,
} from 'lucide-react';
import { GLOBAL, useAppStore } from '../lib/store';
import type { Project } from '../lib/workspace';
import { Modal } from './Modal';
import { Button } from './ui/button';

export function ProjectTree({
  onSelect,
  onConversation,
  onNew,
  onAdd,
  onEdit,
}: {
  onSelect: (id: string) => void;
  onConversation: (scope: string, id: string) => void;
  onNew: (scope: string) => void;
  onAdd: () => void;
  onEdit: (project: Project) => void;
}) {
  const store = useAppStore();
  const [menu, setMenu] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Project | null>(null);
  return (
    <section className="projects-section">
      <div className="projects-heading">
        <h2>{t('项目')}</h2>
        <button
          className="icon-button"
          aria-label={t('添加项目')}
          title={t('添加项目')}
          onClick={onAdd}
        >
          <Plus size={16} />
        </button>
      </div>
      <div className="project-tree" role="tree" aria-label={t('项目与会话')}>
        {store.workspaces.map((project) => {
          const active = store.activeId === project.id,
            expanded = active && !store.collapsedProjects[project.id];
          const chats = store.conversations[project.id] ?? [];
          return (
            <div
              className="project-tree-item"
              key={project.id}
              role="treeitem"
              aria-expanded={expanded}
              aria-selected={active}
            >
              <div className={`project-tree-row ${active ? 'selected' : ''}`}>
                <button
                  className="project-expand"
                  aria-label={`${expanded ? t('折叠') : t('展开')} ${project.name}`}
                  onClick={() =>
                    active
                      ? store.toggleProject(project.id)
                      : onSelect(project.id)
                  }
                >
                  {expanded ? (
                    <ChevronDown size={12} />
                  ) : (
                    <ChevronRight size={12} />
                  )}
                </button>
                <button
                  className="project-tree-name"
                  onClick={() => onSelect(project.id)}
                  title={`${project.environmentId}\n${project.directory}`}
                >
                  <Folder size={14} />
                  <span>{project.name}</span>
                </button>
                <button
                  className="icon-button project-options"
                  aria-label={t('{0} 项目菜单', project.name)}
                  aria-expanded={menu === project.id}
                  onClick={() =>
                    setMenu(menu === project.id ? null : project.id)
                  }
                >
                  <MoreHorizontal size={15} />
                </button>
                {menu === project.id && (
                  <>
                    <button
                      className="menu-dismiss"
                      aria-label={t('关闭项目菜单')}
                      onClick={() => setMenu(null)}
                    />
                    <div className="project-tree-menu">
                      <button
                        onClick={() => {
                          setMenu(null);
                          onEdit(project);
                        }}
                      >
                        <Settings2 size={13} />
                        {t('项目设置')}
                      </button>
                      <button
                        onClick={() => {
                          setMenu(null);
                          setRemoving(project);
                        }}
                      >
                        <Trash2 size={13} />
                        {t('移除项目')}
                      </button>
                    </div>
                  </>
                )}
              </div>
              {expanded && (
                <div className="project-session-children" role="group">
                  {chats.map((chat) => (
                    <button
                      className={`project-session ${active && store.currentConversations[project.id] === chat.id ? 'current' : ''}`}
                      role="treeitem"
                      aria-selected={
                        active &&
                        store.currentConversations[project.id] === chat.id
                      }
                      key={chat.id}
                      onClick={() => onConversation(project.id, chat.id)}
                    >
                      <MessageSquare size={12} />
                      <span>{chat.title}</span>
                      <small>{t('草稿')}</small>
                    </button>
                  ))}
                  <button
                    className={`project-new-session ${active && store.currentConversations[project.id] === null ? 'current' : ''}`}
                    onClick={() => onNew(project.id)}
                    aria-label={t('{0} 新建会话', project.name)}
                  >
                    <Plus size={12} />
                    {t('新建会话')}
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {!store.workspaces.length && (
          <div className="empty-caption">{t('添加项目以开始工作')}</div>
        )}
        {!!store.conversations[GLOBAL]?.length && (
          <div className="unassigned-history">
            <span>{t('未关联项目')}</span>
            {store.conversations[GLOBAL].map((chat) => (
              <button
                className="project-session"
                key={chat.id}
                onClick={() => onConversation(GLOBAL, chat.id)}
              >
                <MessageSquare size={12} />
                <span>{chat.title}</span>
                <small>{t('草稿')}</small>
              </button>
            ))}
          </div>
        )}
      </div>
      <Modal
        title={t('移除项目？')}
        description={t(
          '仅移除 {0} 的 Rovide 记录。真实文件与原生 Agent 历史不会删除，已有终端继续运行。',
          removing?.name ?? '',
        )}
        open={!!removing}
        onClose={() => setRemoving(null)}
      >
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setRemoving(null)}>
            {t('取消')}
          </Button>
          <Button
            onClick={() => {
              if (removing) store.removeWorkspace(removing.id);
              setRemoving(null);
            }}
          >
            {t('移除记录')}
          </Button>
        </div>
      </Modal>
    </section>
  );
}
