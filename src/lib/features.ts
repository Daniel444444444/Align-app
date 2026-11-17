// Public production builds omit the local demonstration entry point.
export const demoEnabled = import.meta.env.DEV && import.meta.env.VITE_ENABLE_DEMO !== 'false'
