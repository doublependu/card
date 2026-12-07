// The worker's side of the robots' host: answers { id, view, ctx } with { id, move }.
export function serveRobots(decide) {
  self.onmessage = ({ data }) => {
    const { id, view, ctx } = data;
    try {
      self.postMessage({ id, move: decide(view, ctx) });
    } catch (error) {
      self.postMessage({ id, error: String(error?.message ?? error) });
    }
  };
}
