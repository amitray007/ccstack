import { Nav } from "./components/Nav";

export function App() {
  return (
    <div className="flex h-screen gap-7 p-7">
      <Nav />
      <main className="flex-1 overflow-y-auto">
        <h1 className="text-page font-semibold tracking-tight text-text">claude-stack</h1>
        <p className="mt-1.5 max-w-[640px] text-body text-text-muted">
          Foundation scaffold — read paths land in the next units.
        </p>
      </main>
    </div>
  );
}
