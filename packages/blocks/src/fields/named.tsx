// The controls of `react-querybuilder` name themselves with a `title` only, which many screen
// readers and every touch screen leave out. `named` puts the same words into a label around one.
import type { ComponentType } from 'react';

/** The control inside a label that says its title: to be read, not seen. */
export function named<P extends { title?: string }>(Control: ComponentType<P>): ComponentType<P> {
  return function Named(props: P) {
    if (!props.title) return <Control {...props} />;
    return (
      // biome-ignore lint/a11y/noLabelWithoutControl: the control is the child, whatever it is
      <label className="contents">
        <span className="sr-only">{props.title}</span>
        <Control {...props} />
      </label>
    );
  };
}
