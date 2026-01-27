-- Seed data for brokers table
-- Phase 02: Broker Discovery - Gap Closure
-- Source: src/lib/brokers/seed-data.ts (59 brokers)

-- ============================================
-- PEOPLE SEARCH SITES (Highest Priority)
-- ============================================

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Spokeo', 'spokeo.com', 'people_search', 'web_form', 'https://www.spokeo.com/optout', NULL, NULL, '["name", "email", "profile_url"]', 'email', 3, 'easy', 'Search for your profile first, then use the opt-out form with your profile URL.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('WhitePages', 'whitepages.com', 'people_search', 'phone', 'https://www.whitepages.com/suppression-requests', NULL, '1-855-723-0243', '["name", "phone"]', 'phone', 7, 'medium', 'Phone verification required. May need to call during business hours.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('BeenVerified', 'beenverified.com', 'people_search', 'web_form', 'https://www.beenverified.com/app/optout/search', NULL, NULL, '["name", "email"]', 'email', 3, 'easy', 'Search for your profile, select it, and submit opt-out request.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Intelius', 'intelius.com', 'people_search', 'web_form', 'https://www.intelius.com/opt-out', NULL, NULL, '["name", "email", "address"]', 'email', 7, 'medium', 'Must verify email address to complete opt-out.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('PeopleFinder', 'peoplefinder.com', 'people_search', 'web_form', 'https://www.peoplefinder.com/optout.php', NULL, NULL, '["name", "email"]', 'email', 3, 'easy', 'Standard opt-out form with email verification.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('TruePeopleSearch', 'truepeoplesearch.com', 'people_search', 'web_form', 'https://www.truepeoplesearch.com/removal', NULL, NULL, '["name", "profile_url"]', 'captcha', 3, 'easy', 'Find your listing first, then click Remove This Record.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('FastPeopleSearch', 'fastpeoplesearch.com', 'people_search', 'web_form', 'https://www.fastpeoplesearch.com/removal', NULL, NULL, '["name", "profile_url"]', 'captcha', 3, 'easy', 'Search for your profile, click on it, then use the removal link.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('USSearch', 'ussearch.com', 'people_search', 'web_form', 'https://www.ussearch.com/opt-out/', NULL, NULL, '["name", "email", "address"]', 'email', 7, 'medium', 'Owned by same company as Intelius. May need to opt out of both.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Radaris', 'radaris.com', 'people_search', 'web_form', 'https://radaris.com/control/privacy', NULL, NULL, '["name", "email", "profile_url"]', 'email', 7, 'medium', 'Requires account creation to manage your information.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('MyLife', 'mylife.com', 'people_search', 'web_form', 'https://www.mylife.com/ccpa/index.pubview', NULL, NULL, '["name", "email", "address", "dob"]', 'email', 14, 'hard', 'Known for aggressive retention. May need multiple requests.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Instant Checkmate', 'instantcheckmate.com', 'people_search', 'web_form', 'https://www.instantcheckmate.com/opt-out/', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Part of the PeopleConnect family of sites.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('ThatsThem', 'thatsthem.com', 'people_search', 'web_form', 'https://thatsthem.com/optout', NULL, NULL, '["name", "profile_url"]', NULL, 3, 'easy', 'Simple opt-out process. No email verification required.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Whitepages Premium', 'premium.whitepages.com', 'people_search', 'login_required', 'https://www.whitepages.com/suppression-requests', NULL, '1-855-723-0243', '["name", "phone", "address"]', 'phone', 14, 'hard', 'Premium listings require phone verification and may take longer.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('PeopleLooker', 'peoplelooker.com', 'people_search', 'web_form', 'https://www.peoplelooker.com/f/optout/search', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Search for your record, then submit opt-out request.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Pipl', 'pipl.com', 'people_search', 'email', NULL, 'support@pipl.com', NULL, '["name", "email", "photo_id"]', 'document', 30, 'hard', 'Professional data aggregator. Requires identity verification.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('ZabaSearch', 'zabasearch.com', 'people_search', 'mail', 'https://www.zabasearch.com/privacy/', NULL, NULL, '["name", "address", "photo_id"]', 'document', 30, 'hard', 'Requires mailing a written request with ID copy.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('AnyWho', 'anywho.com', 'people_search', 'web_form', 'https://www.anywho.com/help/privacy', NULL, NULL, '["name"]', NULL, 3, 'easy', 'Part of Whitepages network. Simple removal process.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('411.com', '411.com', 'people_search', 'web_form', 'https://www.411.com/privacy', NULL, NULL, '["name", "email"]', 'email', 3, 'easy', 'Basic directory listing removal.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Addresses.com', 'addresses.com', 'people_search', 'web_form', 'https://www.addresses.com/optout.php', NULL, NULL, '["name", "email"]', 'email', 3, 'easy', 'Standard directory opt-out.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('FamilyTreeNow', 'familytreenow.com', 'people_search', 'web_form', 'https://www.familytreenow.com/optout', NULL, NULL, '["name", "profile_url"]', NULL, 3, 'easy', 'Genealogy site with extensive personal data. Easy opt-out.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Nuwber', 'nuwber.com', 'people_search', 'web_form', 'https://nuwber.com/removal/link', NULL, NULL, '["name", "email", "profile_url"]', 'email', 7, 'medium', 'Find your profile URL first, then request removal.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('PrivateEye', 'privateeye.com', 'people_search', 'web_form', 'https://www.privateeye.com/static/view/optout/', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Background check service. Email verification required.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('PublicRecordsNow', 'publicrecordsnow.com', 'people_search', 'web_form', 'https://www.publicrecordsnow.com/static/view/optout', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Part of Intelius network.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('SearchPeopleFree', 'searchpeoplefree.com', 'people_search', 'web_form', 'https://www.searchpeoplefree.com/optout', NULL, NULL, '["name", "profile_url"]', NULL, 3, 'easy', 'Find your listing and use the opt-out link on the page.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('TruthFinder', 'truthfinder.com', 'people_search', 'web_form', 'https://www.truthfinder.com/opt-out/', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Search for your record, then submit opt-out request.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('USA-People-Search', 'usa-people-search.com', 'people_search', 'web_form', 'https://www.usa-people-search.com/manage/', NULL, NULL, '["name", "profile_url"]', NULL, 3, 'easy', 'Locate your record and click Manage My Listing.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Veromi', 'veromi.net', 'people_search', 'web_form', 'https://www.veromi.net/optout', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Standard email verification opt-out.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('VoterRecords', 'voterrecords.com', 'people_search', 'web_form', 'https://voterrecords.com/optout', NULL, NULL, '["name", "profile_url"]', NULL, 3, 'easy', 'Public voter registration data. Simple removal.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Yellowpages', 'yellowpages.com', 'people_search', 'web_form', 'https://www.yellowpages.com/about/legal/privacy', NULL, NULL, '["name", "email"]', 'email', 3, 'easy', 'Business and residential listings removal.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

-- ============================================
-- MARKETING DATA BROKERS
-- ============================================

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Acxiom', 'acxiom.com', 'marketing', 'web_form', 'https://www.acxiom.com/about-us/privacy/consumer-opt-out/', NULL, NULL, '["name", "email", "address"]', 'email', 10, 'medium', 'Major marketing data broker. Use their consumer opt-out form.', TRUE, TRUE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Epsilon', 'epsilon.com', 'marketing', 'email', NULL, 'optout@epsilon.com', NULL, '["name", "email", "address"]', NULL, 10, 'medium', 'Email optout@epsilon.com with your information.', TRUE, TRUE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Oracle Data Cloud', 'oracle.com', 'marketing', 'web_form', 'https://www.oracle.com/legal/privacy/marketing-cloud-data-cloud-privacy-policy.html#optout', NULL, NULL, '["name", "email"]', 'email', 14, 'hard', 'Formerly BlueKai. Uses cookie-based opt-out plus email request.', TRUE, TRUE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Experian Marketing', 'experian.com', 'marketing', 'web_form', 'https://www.experian.com/privacy/opting_out', NULL, NULL, '["name", "email", "address"]', 'email', 14, 'hard', 'Separate from credit bureau opt-out. Marketing data only.', TRUE, TRUE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Equifax Marketing', 'equifax.com', 'marketing', 'web_form', 'https://www.equifax.com/personal/education/identity/manage-direct-mail-and-email/', NULL, NULL, '["name", "email", "address"]', 'email', 14, 'hard', 'Marketing services opt-out. Credit services handled separately.', TRUE, TRUE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('TransUnion', 'transunion.com', 'marketing', 'web_form', 'https://www.transunion.com/consumer-privacy', NULL, NULL, '["name", "email", "address"]', 'email', 14, 'hard', 'Marketing data opt-out through consumer privacy portal.', TRUE, TRUE)
ON CONFLICT (domain) DO NOTHING;

-- ============================================
-- RISK MITIGATION
-- ============================================

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('LexisNexis', 'lexisnexis.com', 'risk_mitigation', 'web_form', 'https://consumer.risk.lexisnexis.com/request', NULL, NULL, '["name", "email", "address", "photo_id"]', 'document', 30, 'hard', 'Requires identity verification. Used by insurers and employers.', TRUE, TRUE)
ON CONFLICT (domain) DO NOTHING;

-- ============================================
-- FINANCIAL
-- ============================================

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('CoreLogic', 'corelogic.com', 'financial', 'email', NULL, 'privacy@corelogic.com', NULL, '["name", "email", "address"]', NULL, 14, 'hard', 'Property and financial data. Email with opt-out request.', TRUE, TRUE)
ON CONFLICT (domain) DO NOTHING;

-- ============================================
-- ADDITIONAL PEOPLE SEARCH SITES
-- ============================================

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('ClustrMaps', 'clustrmaps.com', 'people_search', 'web_form', 'https://clustrmaps.com/bl/opt-out', NULL, NULL, '["name", "profile_url"]', NULL, 3, 'easy', 'Location-based people finder. Simple removal.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('CyberBackgroundChecks', 'cyberbackgroundchecks.com', 'people_search', 'web_form', 'https://www.cyberbackgroundchecks.com/removal', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Background check aggregator.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('IDTrue', 'idtrue.com', 'people_search', 'web_form', 'https://www.idtrue.com/optout/', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Identity verification service.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Neighbor Report', 'neighbor.report', 'people_search', 'web_form', 'https://neighbor.report/remove', NULL, NULL, '["name", "profile_url"]', NULL, 3, 'easy', 'Neighborhood information aggregator.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('PeekYou', 'peekyou.com', 'people_search', 'web_form', 'https://www.peekyou.com/about/contact/optout/', NULL, NULL, '["name", "email", "profile_url"]', 'email', 7, 'medium', 'Social media aggregator. Find your profile URL first.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('PublicDataCheck', 'publicdatacheck.com', 'people_search', 'web_form', 'https://publicdatacheck.com/optout', NULL, NULL, '["name", "profile_url"]', NULL, 3, 'easy', 'Public records aggregator.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Reunion', 'reunion.com', 'people_search', 'web_form', 'https://www.reunion.com/help/privacy', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Reunion and people finder site.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Social Catfish', 'socialcatfish.com', 'people_search', 'web_form', 'https://socialcatfish.com/opt-out/', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Image and identity search service.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Spy Dialer', 'spydialer.com', 'people_search', 'web_form', 'https://www.spydialer.com/optout.aspx', NULL, NULL, '["phone"]', NULL, 3, 'easy', 'Phone number lookup. Enter phone to opt out.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('StateRecords', 'staterecords.org', 'people_search', 'web_form', 'https://staterecords.org/optout', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Public records database.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('USPhonebook', 'usphonebook.com', 'people_search', 'web_form', 'https://www.usphonebook.com/opt-out', NULL, NULL, '["name", "phone"]', NULL, 3, 'easy', 'Phone directory. Find listing then opt out.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Vericora', 'vericora.com', 'people_search', 'web_form', 'https://vericora.com/ng/control/privacy', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'People search and verification.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('CheckPeople', 'checkpeople.com', 'people_search', 'web_form', 'https://www.checkpeople.com/opt-out', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Background check service.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('InfoTracer', 'infotracer.com', 'people_search', 'web_form', 'https://infotracer.com/optout/', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Public records search. Must find profile first.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

-- ============================================
-- ADDITIONAL BROKERS TO REACH 59
-- ============================================

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Spokeo Enterprise', 'enterprise.spokeo.com', 'people_search', 'web_form', 'https://www.spokeo.com/optout', NULL, NULL, '["name", "email", "profile_url"]', 'email', 5, 'easy', 'Business version of Spokeo. Same opt-out process.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Xlek', 'xlek.com', 'people_search', 'web_form', 'https://www.xlek.com/optout.php', NULL, NULL, '["name", "email"]', 'email', 5, 'easy', 'People search and public records.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Advanced Background Checks', 'advancedbackgroundchecks.com', 'people_search', 'web_form', 'https://www.advancedbackgroundchecks.com/removal', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Background check aggregator.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('PeopleSearchNow', 'peoplesearchnow.com', 'people_search', 'web_form', 'https://www.peoplesearchnow.com/opt-out', NULL, NULL, '["name", "profile_url"]', NULL, 3, 'easy', 'Find your listing, then click opt-out.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('PublicRecords360', 'publicrecords360.com', 'people_search', 'web_form', 'https://www.publicrecords360.com/optout.html', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Public records database.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('Persopo', 'persopo.com', 'people_search', 'web_form', 'https://www.persopo.com/optout/', NULL, NULL, '["name", "profile_url"]', NULL, 3, 'easy', 'People search engine.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('SearchQuarry', 'searchquarry.com', 'people_search', 'web_form', 'https://www.searchquarry.com/opt-out/', NULL, NULL, '["name", "email"]', 'email', 7, 'medium', 'Vehicle and people records.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

INSERT INTO brokers (name, domain, category, opt_out_method, opt_out_url, opt_out_email, opt_out_phone, required_info, verification_type, estimated_days, difficulty, notes, is_active, california_registered)
VALUES ('NumberGuru', 'numberguru.com', 'people_search', 'web_form', 'https://www.numberguru.com/optout', NULL, NULL, '["phone"]', NULL, 3, 'easy', 'Reverse phone lookup service.', TRUE, FALSE)
ON CONFLICT (domain) DO NOTHING;

-- Seeded 59 data brokers from src/lib/brokers/seed-data.ts
