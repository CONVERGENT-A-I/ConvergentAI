#!/usr/bin/env node
/**
 * CLI tool for ingesting guideline documents
 * 
 * Usage:
 *   npm run rag:ingest -- --source fannie_mae --pdf guidelines/fannie_mae_2024.pdf
 *   npm run rag:ingest:dry -- --source fannie_mae --pdf guidelines/sample.pdf
 */

import * as path from 'path';
import { ingestDocument, supersedeDocument } from '../src/rag/ingest/ingest.js';
import { config, validateConfig, printConfig } from '../src/rag/config.js';
import type { GuidelineSource } from '../src/rag/ingest/structure.js';

interface CLIArgs {
  source?: GuidelineSource;
  pdf?: string;
  name?: string;
  version?: string;
  effectiveDate?: string;
  url?: string;
  dryRun?: boolean;
  skipEmbedding?: boolean;
  force?: boolean; // Skip structure validation (for compact documents)
  supersede?: string; // Old version to supersede
  help?: boolean;
}

function parseArgs(): CLIArgs {
  const args: CLIArgs = {};
  const argv = process.argv.slice(2);
  
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    
    switch (arg) {
      case '--source':
      case '-s':
        args.source = next as GuidelineSource;
        i++;
        break;
      case '--pdf':
      case '-p':
        args.pdf = next;
        i++;
        break;
      case '--name':
      case '-n':
        args.name = next;
        i++;
        break;
      case '--version':
      case '-v':
        args.version = next;
        i++;
        break;
      case '--effective-date':
      case '-e':
        args.effectiveDate = next;
        i++;
        break;
      case '--url':
      case '-u':
        args.url = next;
        i++;
        break;
      case '--dry-run':
      case '--dry':
        args.dryRun = true;
        break;
      case '--skip-embedding':
        args.skipEmbedding = true;
        break;
      case '--force':
        args.force = true;
        break;
      case '--supersede':
        args.supersede = next;
        i++;
        break;
      case '--help':
      case '-h':
        args.help = true;
        break;
    }
  }
  
  return args;
}

function printHelp(): void {
  console.log(`
╔═══════════════════════════════════════════════════════════════════════════╗
║                    Guideline Document Ingestion Tool                      ║
╚═══════════════════════════════════════════════════════════════════════════╝

USAGE:
  npm run rag:ingest -- [options]
  npm run rag:ingest:dry -- [options]  # Dry run mode

REQUIRED OPTIONS:
  --source, -s <source>       Source: "fannie_mae" or "freddie_mac"
  --pdf, -p <path>            Path to PDF file

OPTIONAL:
  --name, -n <name>           Document name (default: extracted from filename)
  --version, -v <version>     Version (default: extracted or current date)
  --effective-date, -e <date> Effective date (default: today)
  --url, -u <url>             Document URL (optional)
  --dry-run, --dry            Dry run: parse and validate without saving
  --skip-embedding            Skip embedding generation (for testing)
  --supersede <old-version>   Mark old version as superseded
  --help, -h                  Show this help

EXAMPLES:
  # Ingest Fannie Mae guide
  npm run rag:ingest -- \\
    --source fannie_mae \\
    --pdf guidelines/fannie_mae/selling_guide_2024.pdf \\
    --version "2024-09" \\
    --effective-date "2024-09-01"

  # Dry run with sample file
  npm run rag:ingest:dry -- \\
    --source fannie_mae \\
    --pdf guidelines/sample_10_pages.pdf

  # Update with new version
  npm run rag:ingest -- \\
    --source fannie_mae \\
    --pdf guidelines/fannie_mae/selling_guide_2025.pdf \\
    --version "2025-01" \\
    --supersede "2024-09"

WORKFLOW:
  1. First time: Run with --dry-run to test
  2. Review QA report output
  3. If passed, run without --dry-run to save
  4. For updates: use --supersede to deactivate old version

ENVIRONMENT:
  Ensure these are set in backend/.env:
  - OPENAI_API_KEY
  - DATABASE_URL
  - RAG_ENABLED=true
`);
}

async function main() {
  const args = parseArgs();
  
  if (args.help) {
    printHelp();
    process.exit(0);
  }
  
  // Validate configuration
  console.log('🔧 Checking configuration...\n');
  printConfig();
  
  const validation = validateConfig();
  if (!validation.valid) {
    console.error('\n❌ Configuration invalid. Fix errors in .env and try again.\n');
    process.exit(1);
  }
  
  // Validate arguments
  if (!args.source) {
    console.error('❌ Error: --source is required (fannie_mae or freddie_mac)\n');
    console.error('Run with --help for usage information.\n');
    process.exit(1);
  }
  
  if (args.source !== 'fannie_mae' && args.source !== 'freddie_mac') {
    console.error('❌ Error: --source must be "fannie_mae" or "freddie_mac"\n');
    process.exit(1);
  }
  
  if (!args.pdf) {
    console.error('❌ Error: --pdf is required\n');
    console.error('Run with --help for usage information.\n');
    process.exit(1);
  }
  
  // Resolve PDF path
  const pdfPath = path.isAbsolute(args.pdf)
    ? args.pdf
    : path.resolve(process.cwd(), args.pdf);
  
  // Extract defaults from filename
  const filename = path.basename(args.pdf, path.extname(args.pdf));
  const documentName = args.name || filename;
  const version = args.version || new Date().toISOString().slice(0, 7); // YYYY-MM
  const effectiveDate = args.effectiveDate
    ? new Date(args.effectiveDate)
    : new Date();
  
  // Common needles for testing (DTI, credit, down payment rules)
  const needles = [
    'debt-to-income',
    'credit score',
    'down payment',
    'loan-to-value',
  ];
  
  // Run ingestion
  const result = await ingestDocument({
    source: args.source,
    documentName,
    version,
    effectiveDate,
    documentUrl: args.url,
    pdfPath,
    dryRun: args.dryRun,
    skipEmbedding: args.skipEmbedding,
    skipStructureValidation: args.force,
    needles: args.dryRun ? needles : undefined,
  });
  
  if (!result.success) {
    console.error('\n❌ Ingestion failed:\n');
    result.errors.forEach(err => console.error(`   - ${err}`));
    process.exit(1);
  }
  
  // If superseding, mark old version inactive
  if (args.supersede && result.documentId && !args.dryRun) {
    console.log(`\n🔄 Superseding old version: ${args.supersede}...`);
    try {
      await supersedeDocument(
        args.source,
        documentName,
        args.supersede,
        result.documentId
      );
    } catch (error: any) {
      console.error(`\n⚠️  Warning: Could not supersede old version: ${error.message}`);
    }
  }
  
  // Print summary
  if (args.dryRun) {
    console.log('\n💡 TIP: Remove --dry-run flag to save to database\n');
  } else {
    console.log('\n📝 Next steps:');
    console.log('   1. Review the QA report above');
    console.log('   2. Test retrieval with a sample query');
    console.log('   3. Ingest additional documents if needed\n');
  }
}

// Run
main().catch((error) => {
  console.error('\n💥 Unhandled error:', error);
  process.exit(1);
});
