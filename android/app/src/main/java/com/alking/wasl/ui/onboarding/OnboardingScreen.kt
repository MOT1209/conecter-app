package com.alking.wasl.ui.onboarding

import androidx.compose.animation.*
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

private data class OnboardPage(val emoji: String, val title: String, val subtitle: String)

private val PAGES = listOf(
    OnboardPage("🌍", "أرسل إلى أي جهاز", "شارك رابطًا أو رقمًا من 4 خانات،\nولا يحتاج الطرف الآخر إلى تثبيت شيء"),
    OnboardPage("🖼️", "شارك من المعرض", "اختر صورك واضغط «مشاركة»\nثم «وصل»"),
    OnboardPage("💻", "كمبيوترك على الشبكة نفسها", "ثبّت وصل على ويندوز\nوانقل الملفات دون إنترنت"),
)

@Composable
fun OnboardingScreen(onFinished: () -> Unit) {
    var page by remember { mutableIntStateOf(0) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .padding(horizontal = 24.dp),
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        /* Skip */
        TextButton(
            onClick = onFinished,
            modifier = Modifier
                .align(Alignment.End)
                .padding(top = 16.dp)
        ) {
            Text("تخطي", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }

        /* Illustration + Text */
        AnimatedContent(targetState = page, label = "page") { p ->
            val item = PAGES[p]
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier.fillMaxWidth()
            ) {
                Box(
                    modifier = Modifier
                        .size(160.dp)
                        .clip(RoundedCornerShape(32.dp))
                        .background(MaterialTheme.colorScheme.primaryContainer),
                    contentAlignment = Alignment.Center
                ) {
                    Text(item.emoji, style = MaterialTheme.typography.displayLarge)
                }

                Spacer(Modifier.height(32.dp))

                Text(
                    text = item.title,
                    style = MaterialTheme.typography.headlineMedium,
                    color = MaterialTheme.colorScheme.onBackground,
                    textAlign = TextAlign.Center
                )

                Spacer(Modifier.height(12.dp))

                Text(
                    text = item.subtitle,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    lineHeight = MaterialTheme.typography.bodyMedium.lineHeight
                )
            }
        }

        /* Bottom: Indicators + Button */
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.padding(bottom = 40.dp)
        ) {
            /* Page Dots */
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PAGES.indices.forEach { i ->
                    Box(
                        modifier = Modifier
                            .size(if (i == page) 24.dp else 8.dp, 8.dp)
                            .clip(CircleShape)
                            .background(
                                if (i == page) MaterialTheme.colorScheme.primary
                                else MaterialTheme.colorScheme.outline
                            )
                    )
                }
            }

            Spacer(Modifier.height(28.dp))

            Button(
                onClick = { if (page < PAGES.lastIndex) page++ else onFinished() },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text(if (page < PAGES.lastIndex) "التالي" else "ابدأ الآن",
                    style = MaterialTheme.typography.labelLarge)
            }
        }
    }
}
