ALTER TABLE `examTemplates` ADD `templatePdfUrl` text;--> statement-breakpoint
ALTER TABLE `examTemplates` ADD `logoUrl` text;--> statement-breakpoint
ALTER TABLE `examTemplates` ADD `clinicName` varchar(256);--> statement-breakpoint
ALTER TABLE `examTemplates` ADD `clinicAddress` text;--> statement-breakpoint
ALTER TABLE `examTemplates` ADD `clinicPhone` varchar(64);--> statement-breakpoint
ALTER TABLE `examTemplates` ADD `clinicEmail` varchar(256);--> statement-breakpoint
ALTER TABLE `examTemplates` ADD `radiologistCro` varchar(64);--> statement-breakpoint
ALTER TABLE `examTemplates` ADD `radiologistName` varchar(256);--> statement-breakpoint
ALTER TABLE `examTemplates` ADD `footerText` text;--> statement-breakpoint
ALTER TABLE `examTemplates` ADD `themeColors` json;