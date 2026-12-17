import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";

/**
 * La caja de una tabla ancha se enfoca con el teclado cuando desborda (axe
 * `scrollable-region-focusable`). axe la da por desplazable con `scrollWidth > clientWidth`, sin
 * margen: el componente tiene que usar el mismo criterio, también con 1 px de desborde.
 */
function sized(scroll: number, client: number) {
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(scroll);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(client);
  const { container } = render(
    <Table>
      <TableBody>
        <TableRow>
          <TableCell>x</TableCell>
        </TableRow>
      </TableBody>
    </Table>,
  );
  return container.querySelector<HTMLElement>('[data-slot="table-container"]')!;
}

describe("Table · caja desplazable enfocable", () => {
  afterEach(() => vi.restoreAllMocks());

  it("con 1 px de desborde ya se puede enfocar", () => {
    expect(sized(391, 390)).toHaveAttribute("tabindex", "0");
  });

  it("sin desborde no es una parada de tabulador", () => {
    expect(sized(390, 390)).not.toHaveAttribute("tabindex");
  });
});
