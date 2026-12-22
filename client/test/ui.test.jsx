import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider, ToastProvider, AuthProvider } from "../src/context/AppContext";
import { CommandPaletteProvider } from "../src/components/CommandPalette";
import App from "../src/App";

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <CommandPaletteProvider>
              <App />
            </CommandPaletteProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  // Signed-out visitor: every API call answers 401.
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () => new Response(JSON.stringify({ error: "Not signed in" }), { status: 401, headers: { "Content-Type": "application/json" } })
    )
  );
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
    const calls = fetch.mock.calls.length;
    await userEvent.click(button);
    expect(await screen.findByText("Enter a valid email address.")).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
    expect(fetch.mock.calls.length).toBe(calls);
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
  it("shows what breaks when a field is removed", async () => {
    renderAt("/demo/commerceflow/impact");
    await userEvent.click(await screen.findByRole("checkbox", { name: "products" }));
    await userEvent.selectOptions(screen.getByLabelText(/change one field of products/), "priceCents");
    await userEvent.click(screen.getByRole("button", { name: "Preview this change" }));
    expect(await screen.findByRole("heading", { name: /This breaks/ })).toBeInTheDocument();
    expect(screen.getByText(/products\.priceCents is removed/)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "How far the change reaches" })).toBeInTheDocument();
  });

  it("says how much of the blueprint the checks can vouch for", async () => {
    renderAt("/demo/commerceflow/validate");
    await userEvent.click(await screen.findByRole("tab", { name: "Coverage" }));
    expect(screen.getByText("Requirements a test covers")).toBeInTheDocument();
    expect(screen.getAllByRole("meter").length).toBeGreaterThan(4);
  });

  it("opens the overview without network calls beyond auth", async () => {
    renderAt("/demo/commerceflow");
    expect(await screen.findByRole("heading", { name: "Overview", level: 1 })).toBeInTheDocument();
    expect(screen.getByText(/nothing here is saved/)).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Project pages" })).toBeInTheDocument();
    const urls = fetch.mock.calls.map(c => String(c[0]));
    expect(urls.every(u => u.includes("/api/auth/"))).toBe(true);
  });

  it("shows details only while something is selected", async () => {
    renderAt("/demo/commerceflow/overview");
    const row = await screen.findByRole("button", { name: /Browse and search catalogue/ });
    expect(screen.queryByRole("complementary", { name: "Details" })).not.toBeInTheDocument();
    await userEvent.click(row);
    expect(screen.getByRole("complementary", { name: "Details" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Close details" }));
    expect(screen.queryByRole("complementary", { name: "Details" })).not.toBeInTheDocument();
  });

  it("lists every item on request", async () => {
    renderAt("/demo/commerceflow/overview");
    await userEvent.click(await screen.findByRole("button", { name: "All items" }));
    expect(screen.getByRole("tree", { name: "All items" })).toBeInTheDocument();
  });

  it("groups the checks and leads with what was found", async () => {
    renderAt("/demo/slotwise/validate");
    expect(await screen.findByRole("button", { name: "Run checks" })).toBeInTheDocument();
    expect(document.querySelectorAll(".suite-row")).toHaveLength(7);
    expect(document.querySelectorAll(".finding").length).toBeGreaterThan(0);
  });

  it("previews a removal without saving anything", async () => {
    renderAt("/demo/commerceflow/impact");
    await userEvent.click((await screen.findAllByRole("checkbox"))[0]);
    await userEvent.click(screen.getByRole("button", { name: /Preview removing/ }));
    expect(await screen.findByText(/This is a preview/)).toBeInTheDocument();
    expect(screen.getAllByText("Removed").length).toBeGreaterThan(0);
  });

  it("offers the generated files and keeps old build links working", async () => {
    renderAt("/demo/learnsphere/build");
    expect(await screen.findByText("Download all")).toBeInTheDocument();
    expect(screen.getAllByText("openapi.json").length).toBeGreaterThan(0);
  });

  it("finds pages with Ctrl+K", async () => {
    renderAt("/demo/commerceflow");
    await screen.findByRole("heading", { name: "Overview", level: 1 });
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    await userEvent.type(await screen.findByPlaceholderText("Search pages, items and projects…"), "checks");
    expect(await screen.findByText("Open Checks")).toBeInTheDocument();
  });

  it("explains unknown demos", async () => {
    renderAt("/demo/does-not-exist");
    expect(await screen.findByText("Demo not found")).toBeInTheDocument();
  });
});
