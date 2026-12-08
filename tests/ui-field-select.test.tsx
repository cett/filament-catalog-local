// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Field } from "@/components/field";
import { Select } from "@/components/select";

// Field and Select on their own, against literal markup. The call sites that adopt them are pinned in ui-r4-pins.test.tsx.

afterEach(() => cleanup());

const html = (node: React.ReactElement): string => render(node).container.innerHTML;

describe("Field, wrapping layout (no htmlFor)", () => {
  it("is a label around a label-text span and the control", () => {
    expect(
      html(
        <Field label="Seller">
          <input name="seller" className="input" />
        </Field>,
      ),
    ).toBe('<label><span class="label">Seller</span><input class="input" name="seller"></label>'); // React writes an input's name last: that is React, not Field
  });

  it("className goes on the label, and only when given", () => {
    expect(
      html(
        <Field label="Note" className="sm:col-span-2">
          <input />
        </Field>,
      ),
    ).toBe('<label class="sm:col-span-2"><span class="label">Note</span><input></label>');
    expect(
      html(
        <Field label="Note" className="">
          <input />
        </Field>,
      ),
    ).toBe('<label class=""><span class="label">Note</span><input></label>');
  });

  it("labelTitle is the title of the label text, after its class", () => {
    expect(
      html(
        <Field label="Ship" labelTitle="Share of the shipping">
          <input />
        </Field>,
      ),
    ).toBe('<label><span class="label" title="Share of the shipping">Ship</span><input></label>');
  });

  it("the label can be rich content, and children can hold more than the control", () => {
    expect(
      html(
        <Field
          label={
            <>
              Max <output>230 °C</output>
            </>
          }
        >
          <input type="range" />
          <span className="note">hint inside</span>
        </Field>,
      ),
    ).toBe(
      '<label><span class="label">Max <output>230 °C</output></span><input type="range"><span class="note">hint inside</span></label>',
    );
  });

  it("the label text names the control for assistive technology and for getByLabelText", () => {
    render(
      <Field label="Currency">
        <input name="currency" />
      </Field>,
    );
    expect(screen.getByLabelText("Currency").getAttribute("name")).toBe("currency");
  });
});

describe("Field, linked layout (htmlFor)", () => {
  const control = <input id="eq-x" name="x" aria-describedby="eq-x-help" />;

  it("is a div with the label, the control and the hint paragraph, in that order", () => {
    expect(
      html(
        <Field label="Name" htmlFor="eq-x" hint="Help text" hintId="eq-x-help">
          {control}
        </Field>,
      ),
    ).toBe(
      '<div><label for="eq-x" class="label">Name</label><input id="eq-x" aria-describedby="eq-x-help" name="x"><p id="eq-x-help" class="mt-1 text-xs leading-relaxed text-faint">Help text</p></div>',
    );
  });

  it("className goes on the div, an empty one stays an empty class attribute", () => {
    expect(
      html(
        <Field label="Name" htmlFor="a" className="sm:col-span-2">
          <input id="a" />
        </Field>,
      ),
    ).toBe('<div class="sm:col-span-2"><label for="a" class="label">Name</label><input id="a"></div>');
    expect(
      html(
        <Field label="Name" htmlFor="a" className="">
          <input id="a" />
        </Field>,
      ),
    ).toBe('<div class=""><label for="a" class="label">Name</label><input id="a"></div>');
  });

  it("the unit follows the label text as ' (unit)'; no unit and an empty unit add nothing", () => {
    expect(
      html(
        <Field label="Nozzle" htmlFor="a" unit="°C">
          <input id="a" />
        </Field>,
      ),
    ).toBe('<div><label for="a" class="label">Nozzle<span class="text-faint"> (°C)</span></label><input id="a"></div>');
    expect(
      html(
        <Field label="Nozzle" htmlFor="a" unit="">
          <input id="a" />
        </Field>,
      ),
    ).toBe('<div><label for="a" class="label">Nozzle</label><input id="a"></div>');
    expect(
      html(
        <Field label="Nozzle" htmlFor="a">
          <input id="a" />
        </Field>,
      ),
    ).toBe('<div><label for="a" class="label">Nozzle</label><input id="a"></div>');
  });

  it("a missing or empty hint renders no paragraph at all", () => {
    for (const hint of [undefined, null, ""]) {
      expect(
        html(
          <Field label="Name" htmlFor="a" hint={hint} hintId="a-help">
            <input id="a" />
          </Field>,
        ),
      ).toBe('<div><label for="a" class="label">Name</label><input id="a"></div>');
      cleanup();
    }
  });

  it("a hint without an id has no id attribute; the hint can be rich content", () => {
    expect(
      html(
        <Field label="Name" htmlFor="a" hint={<em>careful</em>}>
          <input id="a" />
        </Field>,
      ),
    ).toBe(
      '<div><label for="a" class="label">Name</label><input id="a"><p class="mt-1 text-xs leading-relaxed text-faint"><em>careful</em></p></div>',
    );
  });

  it("an empty-string htmlFor is still the linked layout", () => {
    expect(
      html(
        <Field label="Name" htmlFor="">
          <input />
        </Field>,
      ),
    ).toBe('<div><label for="" class="label">Name</label><input></div>');
  });

  it("the caller's ids pair up: the label names the control, the hint describes it", () => {
    render(
      <Field label="Name" htmlFor="eq-name" hint="Help text" hintId="eq-name-help">
        <input id="eq-name" aria-describedby="eq-name-help" />
      </Field>,
    );
    const input = screen.getByLabelText("Name");
    expect(input.id).toBe("eq-name");
    expect(document.getElementById(input.getAttribute("aria-describedby") as string)?.textContent).toBe("Help text");
  });
});

describe("Select", () => {
  const OPTIONS = [
    { value: "yes", label: "Yes" },
    { value: "no", label: "No" },
  ];

  it("renders the options in order, value and label", () => {
    expect(html(<Select options={OPTIONS} />)).toBe(
      '<select class="input"><option value="yes">Yes</option><option value="no">No</option></select>',
    );
  });

  it("an empty option list is an empty select", () => {
    expect(html(<Select options={[]} />)).toBe('<select class="input"></select>');
  });

  it("the placeholder is a leading option with an empty value; without one there is none", () => {
    expect(html(<Select options={OPTIONS} placeholder="Choose" />)).toBe(
      '<select class="input"><option value="">Choose</option><option value="yes">Yes</option><option value="no">No</option></select>',
    );
    expect(html(<Select options={[]} placeholder="Choose" />)).toBe('<select class="input"><option value="">Choose</option></select>');
  });

  it("an empty-string placeholder is still an option (only a missing one is not)", () => {
    expect(html(<Select options={[]} placeholder="" />)).toBe('<select class="input"><option value=""></option></select>');
  });

  it("className defaults to input and an explicit one replaces it", () => {
    expect(html(<Select options={[]} className="input !w-auto" />)).toBe('<select class="input !w-auto"></select>');
    expect(html(<Select options={[]} className="max-w-[8.5rem] cursor-pointer" />)).toBe(
      '<select class="max-w-[8.5rem] cursor-pointer"></select>',
    );
  });

  it("an explicit EMPTY className is respected, only a missing one gets the default", () => {
    expect(html(<Select options={[]} className="" />)).toBe('<select class=""></select>');
  });

  it("the attributes keep the caller's order, and an explicit className keeps its place in it", () => {
    expect(html(<Select options={[]} id="a" name="b" className="input" aria-describedby="c" />)).toBe(
      '<select id="a" name="b" class="input" aria-describedby="c"></select>',
    );
    expect(html(<Select options={[]} className="input" required name="b" />)).toBe('<select class="input" required="" name="b"></select>');
    // no className given: the default comes last
    expect(html(<Select options={[]} id="a" name="b" />)).toBe('<select id="a" name="b" class="input"></select>');
  });

  it("label can be rich content", () => {
    expect(html(<Select options={[{ value: "a", label: <b>Bold</b> }]} />)).toBe(
      '<select class="input"><option value="a"><b>Bold</b></option></select>',
    );
  });

  it("a controlled select reports the chosen value through onChange", () => {
    const onChange = vi.fn((e: React.ChangeEvent<HTMLSelectElement>) => e.target.value);
    render(<Select options={OPTIONS} placeholder="Choose" value="" onChange={onChange} aria-label="Answer" />);
    fireEvent.change(screen.getByLabelText("Answer"), { target: { value: "no" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.results[0].value).toBe("no");
  });

  it("defaultValue selects an option, and disabled and required reach the select", () => {
    render(<Select options={OPTIONS} defaultValue="no" disabled required aria-label="Answer" />);
    const select = screen.getByLabelText("Answer") as HTMLSelectElement;
    expect(select.value).toBe("no");
    expect(select.disabled).toBe(true);
    expect(select.required).toBe(true);
  });
});
