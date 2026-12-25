start.textContent = open ? 'Start now' : texts.start;
field.placeholder = `Your ${texts.name}`;
field['title'] = 'Your name' as string;
start?.setAttribute('aria-label', 'Start the talk');
start.ariaLabel ??= 'Begin';
make('input', { placeholder: 'Type here', className: 'field' });
panel.append(new Text('Good day'));
panel.setAttribute('aria-busy', String(busy));
panel.setAttribute('viewBox', '0 0 24 24');
