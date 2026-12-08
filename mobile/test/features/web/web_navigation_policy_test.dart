import 'package:flutter_test/flutter_test.dart';
import 'package:openmusic/features/web/web_navigation_policy.dart';

void main() {
  final trustedOrigin = Uri.parse('https://music.qqovo.cn');
  final validTicket = List.filled(43, 'A').join();

  test('parseClientOAuthCallbackUri accepts valid github and linuxdo callbacks', () {
    final githubUri = Uri.parse(
      'openmusic://auth/callback?provider=github&purpose=account-login&ticket=$validTicket',
    );
    expect(parseClientOAuthCallbackUri(githubUri), {
      'provider': 'github',
      'ticket': validTicket,
      'purpose': 'account-login',
    });

    final linuxdoUri = Uri.parse(
      'openmusic://auth/callback?provider=LinuxDo&ticket=$validTicket&purpose=unknown',
    );
    expect(parseClientOAuthCallbackUri(linuxdoUri), {
      'provider': 'linuxdo',
      'ticket': validTicket,
    });
  });

  test('parseClientOAuthCallbackUri rejects invalid scheme, host, path, provider or ticket', () {
    expect(
      parseClientOAuthCallbackUri(
        Uri.parse('https://auth/callback?provider=github&ticket=$validTicket'),
      ),
      isNull,
    );
    expect(
      parseClientOAuthCallbackUri(
        Uri.parse('openmusic://other/callback?provider=github&ticket=$validTicket'),
      ),
      isNull,
    );
    expect(
      parseClientOAuthCallbackUri(
        Uri.parse('openmusic://auth/open?provider=github&ticket=$validTicket'),
      ),
      isNull,
    );
    expect(
      parseClientOAuthCallbackUri(
        Uri.parse('openmusic://auth/callback?provider=google&ticket=$validTicket'),
      ),
      isNull,
    );
    expect(
      parseClientOAuthCallbackUri(
        Uri.parse('openmusic://auth/callback?provider=github&ticket=short'),
      ),
      isNull,
    );
  });

  test('decideWebNavigation preserves trusted origin, oauth window and external browser policy', () {
    expect(
      decideWebNavigation(
        candidate: Uri.parse('https://music.qqovo.cn/room/ABC123'),
        trustedOrigin: trustedOrigin,
        oauthActive: false,
        hasUserGesture: false,
      ),
      WebNavigationDecision.allowTrusted,
    );
    expect(
      decideWebNavigation(
        candidate: Uri.parse('https://github.com/login/oauth/authorize'),
        trustedOrigin: trustedOrigin,
        oauthActive: false,
        hasUserGesture: true,
      ),
      WebNavigationDecision.openExternal,
    );
    expect(
      decideWebNavigation(
        candidate: Uri.parse('https://github.com/login/oauth/authorize'),
        trustedOrigin: trustedOrigin,
        oauthActive: true,
        hasUserGesture: false,
      ),
      WebNavigationDecision.allowOauth,
    );
  });
}
