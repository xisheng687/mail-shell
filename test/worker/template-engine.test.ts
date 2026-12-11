import { describe, expect, it } from 'vitest';
import {
  extractVariables,
  injectTrackingPixel,
  interpolateHtml,
  interpolateText,
  renderEmail,
  rewriteLinks,
} from '../../src/worker/template-engine';

describe('template-engine', () => {
  it('extracts unique variable names across subject, html, and text', () => {
    const vars = extractVariables(
      'Welcome {{ name }} to {{app}}',
      '<p>Hi {{name}}, click <a href="{{cta_url}}">here</a></p>',
      'Link: {{cta_url}} ({{plan.tier}})'
    );
    expect(vars).toEqual(['name', 'app', 'cta_url', 'plan.tier']);
  });

  it('interpolates plain text and preserves unknown variables', () => {
    const out = interpolateText('Hi {{name}}, your code is {{code}} ({{unknown}})', {
      name: 'Alice',
      code: '4242',
    });
    expect(out).toBe('Hi Alice, your code is 4242 ({{unknown}})');
  });

  it('HTML-escapes variable values to prevent XSS injection', () => {
    const out = interpolateHtml('<p>Hello {{name}}</p>', {
      name: '<script>alert("xss")</script>',
    });
    expect(out).toBe('<p>Hello &lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;</p>');
  });

  it('rewrites http/https links for click tracking while respecting data-no-track and non-http links', () => {
    const html = [
      '<a href="https://acme.example.com/docs/start?a=1&amp;b=2" class="btn">Start</a>',
      '<a data-href="https://ignored.example.com" href="https://real.example.com/go">DataHref</a>',
      '<a href="https://acme.example.com/unsubscribe" data-no-track>Unsubscribe</a>',
      '<a data-no-track="true" href="https://acme.example.com/privacy">Privacy</a>',
      '<a href="mailto:support@acme.example.com">Email Us</a>',
      '<a href="#top">Back to top</a>',
      '<a href="javascript:void(0)">No-op</a>',
    ].join('\n');

    const rewritten = rewriteLinks(html, 'log_abc123', 'https://mail.example.test/');
    expect(rewritten).toContain(
      'href="https://mail.example.test/t/c/log_abc123?url=https%3A%2F%2Facme.example.com%2Fdocs%2Fstart%3Fa%3D1%26b%3D2"'
    );
    expect(rewritten).toContain('data-href="https://ignored.example.com"');
    expect(rewritten).toContain(
      'href="https://mail.example.test/t/c/log_abc123?url=https%3A%2F%2Freal.example.com%2Fgo"'
    );
    expect(rewritten).toContain('href="https://acme.example.com/unsubscribe" data-no-track');
    expect(rewritten).toContain('data-no-track="true" href="https://acme.example.com/privacy"');
    expect(rewritten).toContain('href="mailto:support@acme.example.com"');
    expect(rewritten).toContain('href="#top"');
    expect(rewritten).toContain('href="javascript:void(0)"');
  });

  it('injects open tracking pixel before </body> or appends when absent', () => {
    const withBody = injectTrackingPixel('<html><body><p>Hello</p></body></html>', 'log_1', 'https://mail.example.test');
    expect(withBody).toMatch(/<p>Hello<\/p><img src="https:\/\/mail\.example\.test\/t\/o\/log_1\.gif"[^>]*\/><\/body>/);

    const fragment = injectTrackingPixel('<p>Fragment</p>', 'log_2', 'https://mail.example.test');
    expect(fragment).toMatch(/^<p>Fragment<\/p><img src="https:\/\/mail\.example\.test\/t\/o\/log_2\.gif"/);
  });

  it('renders full email with interpolation, link rewriting, and tracking pixel', () => {
    const rendered = renderEmail({
      subject: 'Welcome {{name}}!',
      htmlBody:
        '<html><body><p>Hi {{name}}</p><a href="{{url}}">Open</a><a href="https://example.com/unsub" data-no-track>Unsub</a></body></html>',
      textBody: 'Hi {{name}}, open {{url}}',
      vars: { name: 'Bob', url: 'https://acme.example.com/app?ref=welcome&id=9' },
      logId: 'log_999',
      publicUrl: 'https://mail.example.test',
      enableTracking: true,
    });

    expect(rendered.subject).toBe('Welcome Bob!');
    expect(rendered.text).toBe('Hi Bob, open https://acme.example.com/app?ref=welcome&id=9');
    expect(rendered.html).toContain(
      'https://mail.example.test/t/c/log_999?url=https%3A%2F%2Facme.example.com%2Fapp%3Fref%3Dwelcome%26id%3D9'
    );
    expect(rendered.html).toContain('href="https://example.com/unsub" data-no-track');
    expect(rendered.html).toContain('https://mail.example.test/t/o/log_999.gif');
  });
});
