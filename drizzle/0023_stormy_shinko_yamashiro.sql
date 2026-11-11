ALTER TABLE `referral_codes` ADD `memberUserId` int;--> statement-breakpoint
ALTER TABLE `referral_codes` ADD CONSTRAINT `referral_codes_memberUserId_unique` UNIQUE(`memberUserId`);