import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import AdminProductFormPage from "../pages/admin/AdminProductFormPage";
import {
  CAT_BOOKS,
  CAT_TECH,
  adminSession,
  makeAdminProduct,
} from "../test/adminFactories";
import { json, mockServer, renderApp } from "../test/utils";

const PRODUCT = makeAdminProduct({
  id: "p1",
  name: "Wireless Mouse",
  price: 49950,
  stock: 7,
});

function mountForm({ route, handlers = {} }) {
  const server = mockServer({
    ...adminSession(),
    "GET /categories": () => json([CAT_BOOKS, CAT_TECH]),
    ...handlers,
  });
  renderApp(
    <Routes>
      <Route path="/admin/products/new" element={<AdminProductFormPage />} />
      <Route path="/admin/products/:id" element={<AdminProductFormPage />} />
    </Routes>,
    { route, loggedIn: true },
  );
  return { ...server, user: userEvent.setup() };
}

const mountEdit = (handlers = {}) =>
  mountForm({
    route: "/admin/products/p1",
    handlers: {
      "GET /admin/products/:id": () => json(PRODUCT),
      "PUT /products/:id": (call) =>
        json({
          ...PRODUCT,
          ...call.body,
          updatedAt: "2026-12-02T10:00:00.000Z",
        }),
      ...handlers,
    },
  });

const fieldsOf = () => ({
  name: screen.getByLabelText("Name"),
  price: screen.getByLabelText("Price (₹)"),
  stock: screen.getByLabelText("Stock"),
  category: screen.getByLabelText("Category"),
});
const saveButton = () => screen.getByRole("button", { name: "Save changes" });
const warnsOnClose = () => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("new product", () => {
  const handlers = {
    "POST /products": (call) =>
      json(
        {
          ...PRODUCT,
          id: "new1",
          name: call.body.name,
          price: call.body.price,
          stock: call.body.stock,
        },
        201,
      ),
    "GET /admin/products/:id": () =>
      json({ ...PRODUCT, id: "new1", name: "USB Hub" }),
  };

  async function fillAndSubmit(user, price) {
    await user.type(await screen.findByLabelText("Name"), "USB Hub");
    await user.type(screen.getByLabelText("Price (₹)"), price);
    await user.clear(screen.getByLabelText("Stock"));
    await user.type(screen.getByLabelText("Stock"), "5");
    await user.selectOptions(screen.getByLabelText("Category"), CAT_TECH.id);
    await user.click(screen.getByRole("button", { name: "Create product" }));
  }

  it.each([
    ["19.99", 1999],
    ["1.15", 115],
  ])(
    "price %s is sent as the whole number %i (paise), with real types",
    async (text, paise) => {
      const server = mountForm({ route: "/admin/products/new", handlers });

      await fillAndSubmit(server.user, text);

      expect(await screen.findByText(/Product created/)).toBeInTheDocument();
      expect(server.to("POST", "/products")[0].body).toEqual({
        name: "USB Hub",
        description: "",
        price: paise,
        stock: 5,
        category: CAT_TECH.id,
        isActive: true,
      });
    },
  );

  it("checks the form in the browser first: nothing is sent", async () => {
    const server = mountForm({ route: "/admin/products/new", handlers });
    await screen.findByLabelText("Name");

    await server.user.click(
      screen.getByRole("button", { name: "Create product" }),
    );

    expect(
      await screen.findByText("Enter a name (at least 2 characters)"),
    ).toBeInTheDocument();
    expect(screen.getByText(/Enter an amount between/)).toBeInTheDocument();
    expect(screen.getByText("Please choose a category")).toBeInTheDocument();
    expect(server.to("POST", "/products")).toHaveLength(0);
  });

  it("shows a server field error next to its field, and other errors in an alert", async () => {
    let status = 400;
    const server = mountForm({
      route: "/admin/products/new",
      handlers: {
        "POST /products": () =>
          status === 400
            ? json(
                {
                  error: "Validation failed",
                  details: [{ field: "price", message: "Price is too high" }],
                },
                400,
              )
            : json({ error: "Category not found" }, 404),
      },
    });

    await fillAndSubmit(server.user, "10");
    expect(await screen.findByText("Price is too high")).toBeInTheDocument();

    status = 404;
    await server.user.click(
      screen.getByRole("button", { name: "Create product" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Category not found",
    );
  });

  it("the button is disabled while saving, and only one request goes out", async () => {
    const server = mountForm({
      route: "/admin/products/new",
      handlers: {
        ...handlers,
        "POST /products": async () => {
          await new Promise((r) => setTimeout(r, 100));
          return json({ ...PRODUCT, id: "new1" }, 201);
        },
      },
    });

    await fillAndSubmit(server.user, "10");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled(),
    );
    await screen.findByText(/Product created/);
    expect(server.to("POST", "/products")).toHaveLength(1);
  });

  it("without any category it tells you to create one first", async () => {
    mountForm({
      route: "/admin/products/new",
      handlers: { "GET /categories": () => json([]) },
    });
    expect(
      await screen.findByText("Create a category first"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Go to categories" }),
    ).toHaveAttribute("href", "/admin/categories");
  });
});

describe("edit product", () => {
  it("opens with the current values (price back in rupees)", async () => {
    mountEdit();
    await screen.findByLabelText("Name");
    const f = fieldsOf();
    expect(f.name).toHaveValue("Wireless Mouse");
    expect(f.price).toHaveValue("499.50");
    expect(f.stock).toHaveValue("7");
    expect(f.category).toHaveValue(CAT_TECH.id);
    expect(
      screen.getByRole("checkbox", { name: "Visible in the shop" }),
    ).toBeChecked();
    expect(screen.getByText("0 of 8 images used")).toBeInTheDocument();
  });

  it("saving with no changes sends nothing", async () => {
    const server = mountEdit();
    await screen.findByLabelText("Name");

    await server.user.click(saveButton());

    expect(await screen.findByText("No changes to save.")).toBeInTheDocument();
    expect(server.to("PUT", "/products/p1")).toHaveLength(0);
  });

  it("sends ONLY the changed field: the stock is not overwritten with the old number", async () => {
    const server = mountEdit();
    await screen.findByLabelText("Name");
    const f = fieldsOf();
    await server.user.clear(f.price);
    await server.user.type(f.price, "500");
    await server.user.click(saveButton());

    expect(await screen.findByText("Changes saved.")).toBeInTheDocument();
    expect(server.to("PUT", "/products/p1")[0].body).toEqual({ price: 50000 });
  });

  it("several changes at once", async () => {
    const server = mountEdit();
    await screen.findByLabelText("Name");
    const f = fieldsOf();
    await server.user.type(f.name, " Pro");
    await server.user.clear(f.stock);
    await server.user.type(f.stock, "3");
    await server.user.click(
      screen.getByRole("checkbox", { name: "Visible in the shop" }),
    );
    await server.user.click(saveButton());

    await screen.findByText("Changes saved.");
    expect(server.to("PUT", "/products/p1")[0].body).toEqual({
      name: "Wireless Mouse Pro",
      stock: 3,
      isActive: false,
    });
  });

  it("after a save the saved values become the new baseline", async () => {
    const server = mountEdit();
    await screen.findByLabelText("Name");
    const f = fieldsOf();
    await server.user.clear(f.price);
    await server.user.type(f.price, "500");
    await server.user.click(saveButton());
    await screen.findByText("Changes saved.");

    expect(screen.getByLabelText("Price (₹)")).toHaveValue("500");
    await server.user.click(saveButton());

    expect(await screen.findByText("No changes to save.")).toBeInTheDocument();
    expect(server.to("PUT", "/products/p1")).toHaveLength(1);
  });

  it("shows server field errors from a failed save", async () => {
    const server = mountEdit({
      "PUT /products/:id": () =>
        json(
          {
            error: "Validation failed",
            details: [{ field: "stock", message: "Stock cannot be negative" }],
          },
          400,
        ),
    });
    await screen.findByLabelText("Name");
    const f = fieldsOf();
    await server.user.clear(f.stock);
    await server.user.type(f.stock, "2");
    await server.user.click(saveButton());

    expect(
      await screen.findByText("Stock cannot be negative"),
    ).toBeInTheDocument();
  });

  it("warns before the tab is closed while there are unsaved changes, and stops after saving", async () => {
    const server = mountEdit();
    await screen.findByLabelText("Name");
    const f = fieldsOf();
    expect(warnsOnClose()).toBe(false);
    await server.user.type(f.name, "!");
    await waitFor(() => expect(warnsOnClose()).toBe(true));

    await server.user.click(saveButton());
    await screen.findByText("Changes saved.");
    expect(warnsOnClose()).toBe(false);
  });

  it("a hidden product is marked as hidden, with the box unchecked", async () => {
    mountEdit({
      "GET /admin/products/:id": () => json({ ...PRODUCT, isActive: false }),
    });

    expect(await screen.findByText("Hidden")).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Visible in the shop" }),
    ).not.toBeChecked();
  });

  it('an unknown product is "not found"', async () => {
    mountEdit({
      "GET /admin/products/:id": () =>
        json({ error: "Product not found" }, 404),
    });
    expect(
      await screen.findByRole("heading", { name: "Product not found" }),
    ).toBeInTheDocument();
  });
});
