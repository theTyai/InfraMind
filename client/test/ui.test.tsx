import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider, ToastProvider, AuthProvider } from "../src/context/AppContext";
import { CommandPaletteProvider } from "../src/components/CommandPalette";
import App from "../src/App";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ThemeProvider><ToastProvider><AuthProvider><CommandPaletteProvider><App /></CommandPaletteProvider></AuthProvider></ToastProvider></ThemeProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  // Signed-out visitor: every API call answers 401.
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Not signed in" }), { status: 401, headers: { "Content-Type": "application/json" } })));
});

describe("public pages", () => {
  it("renders the landing hero and demo entry points", async () => {
    renderAt("/");
    expect(await screen.findByText(/From Ideas to/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Explore Live Demo/i).length).toBeGreaterThan(0);
  });

  it("validates the sign-in form without calling the API", async () => {
    renderAt("/signin");
    const button = await screen.findByRole("button", { name: "Sign in" });
    const calls = (fetch as any).mock.calls.length;
    await userEvent.click(button);
    expect(await screen.findByText("Enter a valid email address.")).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
    expect((fetch as any).mock.calls.length).toBe(calls);
  });

  it("redirects protected routes to sign in", async () => {
    renderAt("/app/projects");
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });

  it("shows a 404 for unknown routes", async () => {
    renderAt("/nope/nothing");
    expect(await screen.findByText("Page not found")).toBeInTheDocument();
  });
});

describe("demo workspace", () => {
  it("opens the overview with explorer and compiler status, without network calls beyond auth", async () => {
    renderAt("/demo/commerceflow");
    expect(await screen.findByRole("heading", { name: "CommerceFlow", level: 2 })).toBeInTheDocument();
    expect(screen.getByText("Demo · read-only")).toBeInTheDocument();
    expect(screen.getByRole("tree", { name: "Artifacts" })).toBeInTheDocument();
    const urls = (fetch as any).mock.calls.map((c: any[]) => String(c[0]));
    expect(urls.every((u: string) => u.includes("/api/auth/"))).toBe(true);
  });

  it("selecting an explorer item fills the inspector", async () => {
    renderAt("/demo/commerceflow/overview");
    await screen.findByRole("tree", { name: "Artifacts" });
    const item = (await screen.findAllByRole("treeitem"))[0];
    fireEvent.click(item);
    await waitFor(() => expect(screen.getByText("Blast radius")).toBeInTheDocument());
  });

  it("lists the six validation suites", async () => {
    renderAt("/demo/slotwise/validate");
    expect(await screen.findByText("Run compiler")).toBeInTheDocument();
    expect(document.querySelectorAll(".suite-card")).toHaveLength(6);
  });

  it("previews a removal deterministically in Change Impact", async () => {
    renderAt("/demo/commerceflow/impact");
    const boxes = await screen.findAllByRole("checkbox");
    await userEvent.click(boxes[0]);
    await userEvent.click(screen.getByRole("button", { name: /Preview removal/ }));
    expect(await screen.findByText(/Preview only/)).toBeInTheDocument();
    expect(screen.getByText(/removed/)).toBeInTheDocument();
  });

  it("builds downloadable artifacts in Build & History", async () => {
    renderAt("/demo/learnsphere/build");
    expect(await screen.findByText("Download zip")).toBeInTheDocument();
    expect(screen.getAllByText("openapi.json").length).toBeGreaterThan(0);
  });

  it("opens the command palette with Ctrl+K and finds artifacts", async () => {
    renderAt("/demo/commerceflow");
    await screen.findByRole("tree", { name: "Artifacts" });
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = await screen.findByRole("combobox");
    await userEvent.type(input, "validate");
    expect(await screen.findByText("Open Validate")).toBeInTheDocument();
  });

  it("explains unknown demos", async () => {
    renderAt("/demo/does-not-exist");
    expect(await screen.findByText("Demo not found")).toBeInTheDocument();
  });
});
