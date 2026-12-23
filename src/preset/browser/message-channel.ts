// The Tags API ends each update with a message, and jsdom has no `MessageChannel`.
// Node's would keep Jest from exiting, so this one uses the timers of the test.
(globalThis as any).MessageChannel ??= class {
  port1 = { onmessage: undefined as undefined | ((event: object) => void) };
  port2 = {
    postMessage: (data: unknown) => {
      setTimeout(() => this.port1.onmessage?.({ data }));
    },
  };
};
