declare module '*.module.css' {
  const classes: Record<string, string>;
  export default classes;
}

declare module '*.css' {
  const content: string;
  export default content;
}

interface Window {
  electronAPI?: import('../shared/types/ipc.js').ElectronAPI;
}
