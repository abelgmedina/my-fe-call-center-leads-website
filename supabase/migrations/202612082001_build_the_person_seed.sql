-- Build the Person system templates for the upline-agent agency. Safe to re-run.
with target_agency as (
  select id from public.agencies where slug = 'upline-agent'
), seed_tracks (slug, title, summary, sort_order) as (
  values
    ('personal_finance_credit', 'Personal finance and credit', 'Practical education and habits for everyday financial decisions.', 1),
    ('big_purchases', 'Big purchases', 'Prepare thoughtfully for major purchases.', 2),
    ('business', 'Business', 'Build practical knowledge for a business beyond insurance.', 3),
    ('agent_career', 'Agent career', 'Strengthen your insurance career and leadership habits.', 4),
    ('wealth', 'Wealth', 'Learn long-term planning and education basics.', 5)
)
insert into public.btp_tracks (agency_id, slug, title, summary, sort_order, is_system)
select target_agency.id, seed_tracks.slug, seed_tracks.title, seed_tracks.summary, seed_tracks.sort_order, true
from target_agency cross join seed_tracks
on conflict (agency_id, slug) do nothing;

with target_agency as (
  select id from public.agencies where slug = 'upline-agent'
), seed_steps (track_slug, path, slug, title, sort_order, link_target, is_placeholder, is_active) as (
  values
    ('personal_finance_credit', null, 'set_money_goal', 'Set one money goal for the next 90 days', 1, null, false, true),
    ('personal_finance_credit', null, 'build_budget', 'Build a simple monthly budget', 2, null, false, true),
    ('personal_finance_credit', null, 'emergency_fund', 'Start an emergency fund habit', 3, null, false, true),
    ('personal_finance_credit', null, 'pull_reports', 'Get your free credit reports', 4, 'credit_reports', false, true),
    ('personal_finance_credit', null, 'review_reports', 'Review your reports for errors', 5, 'credit_reports', false, true),
    ('personal_finance_credit', null, 'dispute_help', 'Learn your dispute rights', 6, 'credit_reports', false, true),
    ('personal_finance_credit', null, 'credit_habits', 'Build healthy credit habits', 7, null, false, true),
    ('big_purchases', 'general', 'define_purchase_goal', 'Choose your next big purchase goal', 1, null, false, true),
    ('big_purchases', 'vehicle', 'vehicle_budget', 'Plan a vehicle budget you can sustain', 2, null, false, true),
    ('big_purchases', 'vehicle', 'vehicle_financing_basics', 'Learn auto financing basics', 3, null, false, true),
    ('big_purchases', 'apartment', 'apartment_readiness', 'Get ready to apply for an apartment', 4, null, false, true),
    ('big_purchases', 'first_home', 'first_home_slot_1', 'TODO: First home step 1 (Walter Lopez process)', 5, null, true, false),
    ('big_purchases', 'first_home', 'first_home_slot_2', 'TODO: First home step 2 (Walter Lopez process)', 6, null, true, false),
    ('big_purchases', 'first_home', 'first_home_slot_3', 'TODO: First home step 3 (Walter Lopez process)', 7, null, true, false),
    ('big_purchases', 'first_home', 'first_home_slot_4', 'TODO: First home step 4 (Walter Lopez process)', 8, null, true, false),
    ('big_purchases', 'first_home', 'first_home_counseling', 'Talk to a HUD-approved housing counselor', 9, null, false, true),
    ('business', null, 'business_idea', 'Pick a business idea beyond insurance', 1, null, false, true),
    ('business', null, 'choose_entity', 'Learn LLC and entity basics', 2, null, false, true),
    ('business', null, 'form_llc', 'Form your LLC with your state', 3, null, false, true),
    ('business', null, 'get_ein', 'Get an EIN from the IRS', 4, null, false, true),
    ('business', null, 'business_bank', 'Open a business checking account', 5, null, false, true),
    ('business', null, 'business_credit', 'Learn business credit building', 6, null, false, true),
    ('business', null, 'bookkeeping', 'Set up simple record keeping', 7, null, false, true),
    ('agent_career', null, 'licensing', 'Get and keep your license', 1, null, false, true),
    ('agent_career', null, 'contracting', 'Complete contracting and appointments', 2, 'contracting', false, true),
    ('agent_career', null, 'training', 'Finish core sales training', 3, 'resources', false, true),
    ('agent_career', null, 'production_goals', 'Set production goals', 4, null, false, true),
    ('agent_career', null, 'dialing_routine', 'Build a daily calling routine', 5, null, false, true),
    ('agent_career', null, 'recruiting', 'Start recruiting', 6, null, false, true),
    ('agent_career', null, 'own_agency', 'Plan your own agency', 7, null, false, true),
    ('wealth', null, 'long_term_goals', 'Write your long-term goals', 1, null, false, true),
    ('wealth', null, 'investing_basics', 'Learn investing basics', 2, null, false, true),
    ('wealth', null, 'retirement_basics', 'Learn retirement account basics', 3, null, false, true),
    ('wealth', null, 'protection_review', 'Review protection for your family', 4, null, false, true),
    ('wealth', null, 'professional_help', 'Know when to use a qualified professional', 5, null, false, true)
)
insert into public.btp_step_templates (
  agency_id, track_id, path, slug, title, sort_order, link_target, is_placeholder, is_active, is_system
)
select
  target_agency.id, tracks.id, seed_steps.path, seed_steps.slug, seed_steps.title,
  seed_steps.sort_order, seed_steps.link_target, seed_steps.is_placeholder, seed_steps.is_active, true
from seed_steps
join target_agency on true
join public.btp_tracks tracks on tracks.agency_id = target_agency.id and tracks.slug = seed_steps.track_slug
on conflict (track_id, slug) do nothing;

with target_agency as (
  select id from public.agencies where slug = 'upline-agent'
), seed_checklists (track_slug, step_slug, label, sort_order) as (
  values
    ('personal_finance_credit', 'set_money_goal', 'Write the goal in plain words (no balances)', 1),
    ('personal_finance_credit', 'set_money_goal', 'Pick a weekly time commitment', 2),
    ('personal_finance_credit', 'build_budget', 'List income sources', 1),
    ('personal_finance_credit', 'build_budget', 'List fixed bills', 2),
    ('personal_finance_credit', 'build_budget', 'List flexible spending', 3),
    ('personal_finance_credit', 'build_budget', 'Pick one spending cut to try', 4),
    ('personal_finance_credit', 'emergency_fund', 'Choose a separate savings place', 1),
    ('personal_finance_credit', 'emergency_fund', 'Set a small automatic transfer', 2),
    ('personal_finance_credit', 'emergency_fund', 'Review after 30 days', 3),
    ('personal_finance_credit', 'pull_reports', 'Go to AnnualCreditReport.com (official free site)', 1),
    ('personal_finance_credit', 'pull_reports', 'Save your reports privately, do not upload them to notes', 2),
    ('personal_finance_credit', 'review_reports', 'Check names, addresses, and accounts you do not recognize', 1),
    ('personal_finance_credit', 'review_reports', 'Note questions for a coach without private identifiers', 2),
    ('personal_finance_credit', 'dispute_help', 'Read the CFPB dispute guide', 1),
    ('personal_finance_credit', 'dispute_help', 'Use the Credit Reports section for dispute letter drafts if enabled', 2),
    ('personal_finance_credit', 'credit_habits', 'Pay on time plan', 1),
    ('personal_finance_credit', 'credit_habits', 'Keep card usage low plan', 2),
    ('personal_finance_credit', 'credit_habits', 'Avoid unnecessary new applications', 3),
    ('big_purchases', 'define_purchase_goal', 'Vehicle, apartment, or home', 1),
    ('big_purchases', 'define_purchase_goal', 'Target month', 2),
    ('big_purchases', 'vehicle_budget', 'Estimate a comfortable monthly payment range privately', 1),
    ('big_purchases', 'vehicle_budget', 'Plan for insurance and maintenance', 2),
    ('big_purchases', 'vehicle_financing_basics', 'Read the CFPB auto loan guide', 1),
    ('big_purchases', 'vehicle_financing_basics', 'Prepare questions for lenders', 2),
    ('big_purchases', 'apartment_readiness', 'Gather income documents privately', 1),
    ('big_purchases', 'apartment_readiness', 'Review rental history and references', 2),
    ('big_purchases', 'apartment_readiness', 'Read lease questions to ask', 3),
    ('big_purchases', 'first_home_slot_1', 'TODO', 1),
    ('big_purchases', 'first_home_slot_2', 'TODO', 1),
    ('big_purchases', 'first_home_slot_3', 'TODO', 1),
    ('big_purchases', 'first_home_slot_4', 'TODO', 1),
    ('big_purchases', 'first_home_counseling', 'Find a HUD-approved counselor', 1),
    ('big_purchases', 'first_home_counseling', 'Write down your questions', 2),
    ('business', 'business_idea', 'Write the idea in one sentence', 1),
    ('business', 'business_idea', 'Who is the customer', 2),
    ('business', 'choose_entity', 'Read the SBA plan your business guide', 1),
    ('business', 'choose_entity', 'Note questions for a tax or legal professional', 2),
    ('business', 'form_llc', 'Use your state registry (California business portal or Florida Sunbiz)', 1),
    ('business', 'form_llc', 'Save your formation confirmation privately', 2),
    ('business', 'get_ein', 'Use the official IRS site only (free)', 1),
    ('business', 'get_ein', 'Never pay a third party for an EIN', 2),
    ('business', 'business_bank', 'Compare bank and credit union options', 1),
    ('business', 'business_bank', 'Learn FDIC and NCUA protection basics', 2),
    ('business', 'business_credit', 'Separate business and personal spending', 1),
    ('business', 'business_credit', 'Learn business credit vocabulary', 2),
    ('business', 'bookkeeping', 'Choose a record keeping method', 1),
    ('business', 'bookkeeping', 'Monthly review habit', 2),
    ('agent_career', 'licensing', 'Pre-licensing course done', 1),
    ('agent_career', 'licensing', 'State exam passed', 2),
    ('agent_career', 'licensing', 'License active and renewal date noted', 3),
    ('agent_career', 'contracting', 'Contracting paperwork submitted', 1),
    ('agent_career', 'contracting', 'Appointments confirmed', 2),
    ('agent_career', 'training', 'Script practice', 1),
    ('agent_career', 'training', 'Product knowledge', 2),
    ('agent_career', 'training', 'Role play with your manager', 3),
    ('agent_career', 'production_goals', 'Weekly activity goal', 1),
    ('agent_career', 'production_goals', 'Monthly policy goal', 2),
    ('agent_career', 'dialing_routine', 'Block calling time', 1),
    ('agent_career', 'dialing_routine', 'Log results', 2),
    ('agent_career', 'recruiting', 'List people you would invite', 1),
    ('agent_career', 'recruiting', 'Share the agency story', 2),
    ('agent_career', 'own_agency', 'Learn the agency model', 1),
    ('agent_career', 'own_agency', 'Set a leadership goal', 2),
    ('wealth', 'long_term_goals', '1 year, 5 year, 10 year goals in plain words', 1),
    ('wealth', 'investing_basics', 'Learn risk, diversification, and fees', 1),
    ('wealth', 'investing_basics', 'Use investor.gov education', 2),
    ('wealth', 'retirement_basics', 'Learn IRA and employer plan basics from official sources', 1),
    ('wealth', 'protection_review', 'Life insurance basics', 1),
    ('wealth', 'protection_review', 'Emergency plan', 2),
    ('wealth', 'professional_help', 'List questions for a licensed advisor or tax professional', 1)
)
insert into public.btp_checklist_templates (agency_id, step_template_id, label, sort_order)
select target_agency.id, steps.id, seed_checklists.label, seed_checklists.sort_order
from seed_checklists
join target_agency on true
join public.btp_tracks tracks on tracks.agency_id = target_agency.id and tracks.slug = seed_checklists.track_slug
join public.btp_step_templates steps on steps.agency_id = target_agency.id and steps.track_id = tracks.id and steps.slug = seed_checklists.step_slug
on conflict (step_template_id, label) do nothing;
