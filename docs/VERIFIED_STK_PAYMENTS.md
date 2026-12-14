# Verified STK checkout pilot

- Regular Wi-Fi purchases use the server's fixed KES packages 10/15/20/30 and the
  router-observed device at trusted ingress. If that device cannot be observed
  uniquely, checkout stops before requesting payment.
- Initiation is opt-in with `MPESA_ENABLED=true` and
  `FASTNET_ACCESS_PROVISIONING_ENABLED=true`, valid provider settings for the
  selected environment, and an HTTPS callback. Enable only after the durable
  worker, ingress configuration, and approved router have been checked.
- Successful callback processing requires an authenticated STK Query response
  confirming the exact checkout created by the fixed-price request. The callback
  amount must match the stored price; if the provider returns an amount it must
  also match. An unconfirmed or failed notification never completes, downgrades,
  or extends a payment. Payment transition and provisioning enqueue share one
  database transaction, with an atomic pending-state claim.
- The status endpoint distinguishes payment from access provisioning. An
  ambiguous initiation stays pending; support should reconcile it before another
  charge is attempted. Earlier pending payments and loans are outside this pilot
  and need independent reconciliation. The regular callback does not settle loans.
- Local tests use mocked provider/router/database interfaces. Live collection,
  callback retries, deployment proxy topology, provider response fields, and
  network provisioning must be validated in an authorized pilot before release.
