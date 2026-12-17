"""Run from starbook: python -m scripts.check_ai [--config-only]."""
import argparse
from pathlib import Path
from dotenv import load_dotenv
from server.ai import AIError, generate_text, settings, validate


def main():
    parser = argparse.ArgumentParser(description='AI connection check (never prints API keys)')
    parser.add_argument('--config-only', action='store_true', help='Check settings without an API request')
    args = parser.parse_args()
    load_dotenv(Path(__file__).resolve().parents[1]/'.env')
    try:
        config = settings()
        validate(config)
        if config.mode != 'live':
            raise AIError('AI_MODE=live로 설정해 주세요. start-test.bat은 demo 모드입니다.')
        print(f'Provider: {config.provider} / Model: {config.model}')
        if args.config_only:
            print('Configuration OK (API key has not been validated with the provider).')
            return 0
        text = generate_text('한국어로 짧게 답해 주세요.', '연결 성공이라고 한 문장으로 답해 주세요.')
        print('AI connection succeeded.')
        print(text)
        return 0
    except AIError as error:
        print('AI check failed: '+error.public_message)
        return 1
    except Exception:
        print('AI check failed. Check .env, installed requirements, and internet connection.')
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
