// One literal of each object the stand-in makes for reading revenue, typed by the SDK: the types
// are checked by `tab2-checks.mjs types`, and revenue-routes.test.ts holds the stand-in's objects
// against their fields. Only the SDK's types are imported.
import type Stripe from 'stripe';

const AT = 1_764_979_195;

export const invoicePayment: Stripe.InvoicePayment = {
  id: 'inpay_mock',
  object: 'invoice_payment',
  amount_paid: 4500,
  amount_requested: 4500,
  created: AT,
  currency: 'eur',
  invoice: 'in_mock',
  is_default: true,
  livemode: false,
  payment: { type: 'payment_intent', payment_intent: 'pi_mock' },
  status: 'paid',
  status_transitions: { canceled_at: null, paid_at: AT },
};

export const charge: Stripe.Charge = {
  id: 'ch_mock',
  object: 'charge',
  amount: 4500,
  amount_captured: 4500,
  amount_refunded: 0,
  application: null,
  application_fee: null,
  application_fee_amount: null,
  balance_transaction: 'txn_mock',
  billing_details: {
    address: null,
    email: null,
    name: null,
    phone: null,
    tax_id: null,
  },
  calculated_statement_descriptor: null,
  captured: true,
  created: AT,
  currency: 'eur',
  customer: 'cus_mock',
  description: null,
  disputed: false,
  failure_balance_transaction: null,
  failure_code: null,
  failure_message: null,
  fraud_details: null,
  livemode: false,
  metadata: {},
  on_behalf_of: null,
  outcome: null,
  paid: true,
  payment_intent: 'pi_mock',
  payment_method: null,
  payment_method_details: null,
  receipt_email: null,
  receipt_number: null,
  receipt_url: null,
  refunded: false,
  review: null,
  shipping: null,
  source: null,
  source_transfer: null,
  statement_descriptor: null,
  statement_descriptor_suffix: null,
  status: 'succeeded',
  transfer_data: null,
  transfer_group: null,
};

export const refund: Stripe.Refund = {
  id: 're_mock',
  object: 'refund',
  amount: 4500,
  application: null,
  balance_transaction: 'txn_mock',
  charge: 'ch_mock',
  created: AT,
  currency: 'eur',
  customer: 'cus_mock',
  customer_account: null,
  metadata: {},
  payment_intent: 'pi_mock',
  payment_method: null,
  reason: 'requested_by_customer',
  receipt_number: null,
  source_transfer_reversal: null,
  status: 'succeeded',
  transfer_reversal: null,
};

export const balanceTransaction: Stripe.BalanceTransaction = {
  id: 'txn_mock',
  object: 'balance_transaction',
  amount: -4500,
  available_on: AT,
  balance_type: 'payments',
  created: AT,
  currency: 'eur',
  description: null,
  exchange_rate: null,
  fee: 0,
  fee_details: [],
  net: -4500,
  reporting_category: 'dispute',
  source: 'du_mock',
  status: 'available',
  type: 'adjustment',
};

export const dispute: Stripe.Dispute = {
  id: 'du_mock',
  object: 'dispute',
  amount: 4500,
  balance_transactions: [balanceTransaction],
  charge: 'ch_mock',
  created: AT,
  currency: 'eur',
  enhanced_eligibility_types: [],
  evidence: {
    access_activity_log: null,
    appeal: null,
    billing_address: null,
    cancellation_policy: null,
    cancellation_policy_disclosure: null,
    cancellation_rebuttal: null,
    customer_communication: null,
    customer_email_address: null,
    customer_name: null,
    customer_purchase_ip: null,
    customer_signature: null,
    duplicate_charge_documentation: null,
    duplicate_charge_explanation: null,
    duplicate_charge_id: null,
    enhanced_evidence: {},
    product_description: null,
    receipt: null,
    refund_policy: null,
    refund_policy_disclosure: null,
    refund_refusal_explanation: null,
    service_date: null,
    service_documentation: null,
    shipping_address: null,
    shipping_carrier: null,
    shipping_date: null,
    shipping_documentation: null,
    shipping_tracking_number: null,
    uncategorized_file: null,
    uncategorized_text: null,
  },
  evidence_details: {
    due_by: null,
    enhanced_eligibility: {},
    has_evidence: false,
    past_due: false,
    submission_count: 0,
    submission_method: 'not_submitted',
  },
  intended_submission_method: null,
  is_charge_refundable: false,
  livemode: false,
  metadata: {},
  payment_intent: 'pi_mock',
  reason: 'general',
  status: 'needs_response',
};

const envelope = {
  id: 'evt_mock',
  object: 'event' as const,
  api_version: '2026-11-18.endive',
  created: AT,
  livemode: false,
  pending_webhooks: 1,
  request: { id: null, idempotency_key: null },
};

export const chargeRefunded: Stripe.ChargeRefundedEvent = {
  ...envelope,
  type: 'charge.refunded',
  data: { object: charge },
};

export const refundUpdated: Stripe.RefundUpdatedEvent = {
  ...envelope,
  type: 'refund.updated',
  data: { object: refund },
};

export const refundFailed: Stripe.RefundFailedEvent = {
  ...envelope,
  type: 'refund.failed',
  data: { object: refund },
};

export const fundsWithdrawn: Stripe.ChargeDisputeFundsWithdrawnEvent = {
  ...envelope,
  type: 'charge.dispute.funds_withdrawn',
  data: { object: dispute },
};

export const fundsReinstated: Stripe.ChargeDisputeFundsReinstatedEvent = {
  ...envelope,
  type: 'charge.dispute.funds_reinstated',
  data: { object: dispute },
};
