export type Route = {
  name: string;
  target: string;
  port: number;
  jumpHosts: string[];
};
export type Workspace = {
  routeName: string;
  routes: Route[];
  directory: string;
  sftp: string;
};
export type Endpoint = {
  target: string;
  port: number | null;
  jumpHosts?: string[];
  workspace?: Workspace;
};
export function workspace(h: Endpoint): Workspace {
  return {
    routeName: '',
    routes: [],
    directory: '',
    sftp: 'manual',
    ...h.workspace,
  };
}
export function promote(h: Endpoint, i: number) {
  const w = workspace(h),
    r = w.routes[i];
  if (
    !r ||
    !h.target.trim() ||
    !h.port ||
    !r.target.trim() ||
    !r.port ||
    !r.name.trim()
  )
    return;
  const previous = {
    name: w.routeName || h.target,
    target: h.target.trim(),
    port: h.port,
    jumpHosts: h.jumpHosts ?? [],
  };
  return {
    target: r.target,
    port: r.port,
    jumpHosts: r.jumpHosts,
    workspace: {
      ...w,
      routeName: r.name,
      routes: w.routes.map((a, j) => (i === j ? previous : a)),
    },
  };
}
