# Test key, not a secret

`saml-key.pem` and `saml-cert.pem` are the signing key and the self-signed certificate of the SAML
identity provider stand-in (`tools/idp-mock/saml.mjs`, T12ES01). They were made once with

    openssl req -x509 -newkey rsa:2048 -nodes -keyout saml-key.pem -out saml-cert.pem \
      -days 36500 -sha256 -subj "/CN=idp-mock SAML test signer (not a secret)"

They sign test assertions only. No real identity provider, tenant or deployment trusts them; never
configure this certificate outside tests and local development.
